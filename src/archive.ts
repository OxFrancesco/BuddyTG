import type { TelegramClient } from "@mtcute/bun"
import type { Message } from "@mtcute/core"
import { Console, Effect } from "effect"
import { constants } from "node:fs"
import { lstat, mkdir, open, readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { FileTransferError } from "./file-commands"
import { ensurePrivateDirectory, escapeTerminalText } from "./file-transfer"
import { parsePositive, parseTokens, safeJson, UNTRUSTED_HEADER } from "./messages"
import { savedMessageTags } from "./saved"
import { makeAuthedClient, saveSession, tg } from "./telegram"

/**
 * A local, append-only copy of Saved Messages. Each line is one snapshot of a
 * message; the last line for an ID wins. `saved delete` writes here first, so a
 * deleted message always survives on this machine.
 */
export const ARCHIVE_FILE = "saved-messages.jsonl"

export interface ArchiveRecord {
  readonly id: number
  readonly date: string
  readonly text?: string
  readonly links: ReadonlyArray<string>
  readonly media?: string
  readonly tags?: ReadonlyArray<string>
  readonly forwarded?: true
  readonly archivedAt: string
  readonly deletedAt?: string
}

export type ArchiveCommand =
  | { readonly action: "archive"; readonly domain: string | undefined }
  | {
      readonly action: "archived"
      readonly domain: string | undefined
      readonly deletedOnly: boolean
      readonly limit: number
    }

export const archiveDirectory = (env: Record<string, string | undefined> = process.env) => {
  const explicit = env.BUDDYTG_ARCHIVE_DIR?.trim()
  if (explicit) return isAbsolute(explicit) ? resolve(explicit) : resolve(homedir(), explicit)
  const xdg = env.XDG_DATA_HOME?.trim()
  const base = xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".local", "share")
  return join(base, "buddytg", "archive")
}

const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/

const stripWww = (host: string) => host.replace(/^www\./, "")

export const normalizeDomain = (raw: string) => {
  const domain = stripWww(raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
  if (!DOMAIN_RE.test(domain)) throw new Error(`Invalid domain: ${raw.slice(0, 80)}`)
  return domain
}

const hostOf = (link: string) => {
  try {
    return stripWww(new URL(/^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`).hostname.toLowerCase())
  } catch {
    return undefined
  }
}

/** `x.com` matches `x.com`, `www.x.com` and `mobile.x.com`, never `notx.com`. */
export const linkMatchesDomain = (link: string, domain: string) => {
  const host = hostOf(link)
  return host !== undefined && (host === domain || host.endsWith(`.${domain}`))
}

/** Every link in a message: plain URLs, links hidden behind text, and the link preview. */
export const messageLinks = (message: Message): string[] => {
  const links = new Set<string>()
  for (const entity of message.entities) {
    if (entity.is("url")) links.add(entity.text)
    else if (entity.is("text_link")) links.add(entity.params.url)
  }
  if (message.media?.type === "webpage" && message.media.preview.url) links.add(message.media.preview.url)
  return [...links]
}

export const archiveRecord = (message: Message, archivedAt: Date, deletedAt?: Date): ArchiveRecord => {
  const tags = savedMessageTags(message)
  return {
    id: message.id,
    date: message.date.toISOString(),
    ...(message.isContentProtected || !message.text ? {} : { text: message.text }),
    links: message.isContentProtected ? [] : messageLinks(message),
    ...(message.media ? { media: message.media.type } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(message.forward ? { forwarded: true as const } : {}),
    archivedAt: archivedAt.toISOString(),
    ...(deletedAt ? { deletedAt: deletedAt.toISOString() } : {}),
  }
}

/** The fields that make two snapshots of one message different. */
const contentKey = (record: ArchiveRecord) =>
  JSON.stringify([record.text, record.links, record.media, record.tags, record.forwarded, record.deletedAt !== undefined])

export const recordMatchesDomain = (record: ArchiveRecord, domain: string) =>
  record.links.some((link) => linkMatchesDomain(link, domain))

const isRecord = (value: unknown): value is ArchiveRecord =>
  typeof value === "object" &&
  value !== null &&
  Number.isSafeInteger((value as ArchiveRecord).id) &&
  typeof (value as ArchiveRecord).date === "string" &&
  Array.isArray((value as ArchiveRecord).links)

/** Collapses the log to the latest snapshot per message ID. Unreadable lines are skipped. */
export const parseArchive = (contents: string) => {
  const records = new Map<number, ArchiveRecord>()
  for (const line of contents.split("\n")) {
    if (!line.trim()) continue
    try {
      const value: unknown = JSON.parse(line)
      if (isRecord(value)) records.set(value.id, value)
    } catch {
      continue
    }
  }
  return records
}

const fileError = (error: unknown) =>
  new FileTransferError({ message: error instanceof Error ? error.message : String(error) })

export const readArchive = (directory: string) =>
  Effect.tryPromise({
    try: async () => {
      const path = join(directory, ARCHIVE_FILE)
      const stats = await lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined
        throw error
      })
      if (!stats) return new Map<number, ArchiveRecord>()
      if (!stats.isFile()) throw new Error(`Refusing archive: ${path} is not a regular file`)
      return parseArchive(await readFile(path, "utf8"))
    },
    catch: fileError,
  })

export const appendArchive = (directory: string, records: ReadonlyArray<ArchiveRecord>) =>
  Effect.tryPromise({
    try: async () => {
      const path = join(directory, ARCHIVE_FILE)
      if (records.length === 0) return path
      await mkdir(dirname(directory), { recursive: true, mode: 0o700 })
      await ensurePrivateDirectory(directory)
      const file = await open(
        path,
        constants.O_CREAT | constants.O_APPEND | constants.O_WRONLY | constants.O_NOFOLLOW,
        0o600,
      )
      try {
        const stats = await file.stat()
        if (!stats.isFile()) throw new Error(`Refusing archive: ${path} is not a regular file`)
        await file.chmod(0o600)
        await file.writeFile(records.map((record) => `${safeJson(record)}\n`).join(""))
        await file.sync()
      } finally {
        await file.close()
      }
      return path
    },
    catch: fileError,
  })

const parseDomainFlag = (values: Map<string, string | undefined>) => {
  if (!values.has("--domain")) return undefined
  const raw = values.get("--domain")
  if (raw === undefined || raw.startsWith("--")) throw new Error("--domain requires a domain such as x.com")
  return normalizeDomain(raw)
}

export const parseArchiveArgs = (tokens: readonly string[]): Extract<ArchiveCommand, { action: "archive" }> => {
  const { values, positional } = parseTokens(tokens, new Set(["--domain"]))
  if (positional.length > 0) throw new Error("Usage: buddytg saved archive [--domain <domain>]")
  return { action: "archive", domain: parseDomainFlag(values) }
}

export const parseArchivedArgs = (tokens: readonly string[]): Extract<ArchiveCommand, { action: "archived" }> => {
  const { values, positional } = parseTokens(tokens, new Set(["--domain", "--limit"]), new Set(["--deleted"]))
  if (positional.length > 0) throw new Error("Usage: buddytg saved archived [--domain <domain>] [--deleted] [--limit n]")
  return {
    action: "archived",
    domain: parseDomainFlag(values),
    deletedOnly: values.has("--deleted"),
    limit: values.has("--limit") ? parsePositive("--limit", values.get("--limit"), 1000) : 50,
  }
}

/** Copy Saved Messages that are new or changed since the last snapshot. Nothing in Telegram changes. */
export const archiveSavedMessages = Effect.fn("archiveSavedMessages")(function* (
  options: Extract<ArchiveCommand, { action: "archive" }>,
) {
  const directory = archiveDirectory()
  const existing = yield* readArchive(directory)
  const client: TelegramClient = yield* makeAuthedClient
  const now = new Date()
  const fresh: ArchiveRecord[] = []
  let unchanged = 0
  yield* tg(async () => {
    for await (const message of client.iterHistory("me")) {
      if (message.isService) continue
      const record = archiveRecord(message, now)
      if (options.domain !== undefined && !recordMatchesDomain(record, options.domain)) continue
      const previous = existing.get(record.id)
      if (previous && contentKey(previous) === contentKey(record)) unchanged += 1
      else fresh.push(record)
    }
  })
  yield* saveSession(client)
  const path = yield* appendArchive(directory, fresh)
  const scope = options.domain === undefined ? "" : ` with ${options.domain} links`
  yield* Console.log(
    `Archived ${fresh.length} saved message${fresh.length === 1 ? "" : "s"}${scope} (${unchanged} already up to date) in ${escapeTerminalText(path)}.`,
  )
}, Effect.scoped)

/** Read the local archive only; Telegram is not contacted. Newest first. */
export const listArchived = Effect.fn("listArchived")(function* (
  options: Extract<ArchiveCommand, { action: "archived" }>,
) {
  const records = [...(yield* readArchive(archiveDirectory())).values()]
    .filter((record) => !options.deletedOnly || record.deletedAt !== undefined)
    .filter((record) => options.domain === undefined || recordMatchesDomain(record, options.domain))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .slice(0, options.limit)
  if (records.length === 0) return yield* Console.log("No archived Saved Messages.")
  yield* Console.log(UNTRUSTED_HEADER)
  for (const record of records) yield* Console.log(safeJson(record))
})

export const runArchiveCommand = (command: ArchiveCommand) =>
  command.action === "archive" ? archiveSavedMessages(command) : listArchived(command)
