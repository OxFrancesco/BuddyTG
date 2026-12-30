import type { TelegramClient } from "@mtcute/bun"
import { Long, type Message, type tl } from "@mtcute/core"
import { Console, Effect } from "effect"
import {
  appendArchive,
  archiveDirectory,
  archiveRecord,
  parseArchiveArgs,
  parseArchivedArgs,
  runArchiveCommand,
  type ArchiveCommand,
} from "./archive"
import { escapeTerminalText } from "./file-transfer"
import { parsePositive, parseTokens, safeJson } from "./messages"
import { makeAuthedClient, saveSession, TelegramError, tg } from "./telegram"

export const MAX_SAVED_DELETE_IDS = 100
export const MAX_SAVED_LABEL_TITLE_CHARS = 12

export type TagReaction = tl.RawReactionEmoji | tl.RawReactionCustomEmoji

export type SavedCommand =
  | { readonly action: "delete"; readonly messageIds: ReadonlyArray<number> }
  | {
      readonly action: "label"
      readonly mode: "add"
      readonly messageId: number
      readonly tag: string
      readonly title: string | undefined
      readonly replace: boolean
    }
  | { readonly action: "label"; readonly mode: "remove"; readonly messageId: number; readonly tag: string }
  | { readonly action: "label"; readonly mode: "clear"; readonly messageId: number }
  | { readonly action: "labels"; readonly mode: "list" }
  | { readonly action: "labels"; readonly mode: "rename"; readonly tag: string; readonly title: string }
  | { readonly action: "labels"; readonly mode: "unname"; readonly tag: string }
  | ArchiveCommand

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const CUSTOM_EMOJI_PREFIX = "custom:"
const UINT64_RE = /^[1-9][0-9]{0,19}$/

/** Telegram's standard reactions omit variation selector-16 (U+FE0F). */
export const normalizeEmojiReaction = (value: string) => value.trim().replace(/\uFE0F/g, "")

export const isTagReaction = (reaction: tl.TypeReaction): reaction is TagReaction =>
  reaction._ === "reactionEmoji" || reaction._ === "reactionCustomEmoji"

export const formatTagReaction = (reaction: tl.TypeReaction): string | undefined => {
  if (reaction._ === "reactionEmoji") return reaction.emoticon
  if (reaction._ === "reactionCustomEmoji") return `${CUSTOM_EMOJI_PREFIX}${reaction.documentId.toString()}`
  return undefined
}

export const tagReactionKey = (reaction: tl.TypeReaction): string | undefined => {
  if (reaction._ === "reactionEmoji") return `emoji:${normalizeEmojiReaction(reaction.emoticon)}`
  if (reaction._ === "reactionCustomEmoji") return `custom:${reaction.documentId.toString()}`
  return undefined
}

export const validateTagInput = (raw: string): string => {
  const tag = raw.trim()
  if (!tag) throw new Error("Tag cannot be empty.")
  if (CONTROL_CHARS.test(tag)) throw new Error("Tag cannot contain control characters or newlines.")
  if (tag.startsWith("-")) throw new Error("Tag cannot start with '-'.")
  if (tag.length > 64) throw new Error("Tag is too long.")
  return tag
}

export const validateLabelTitle = (raw: string): string => {
  const title = raw.trim()
  if (!title) throw new Error("Label title cannot be empty.")
  if (CONTROL_CHARS.test(title)) throw new Error("Label title cannot contain control characters or newlines.")
  if (title.startsWith("--")) throw new Error("Label title cannot start with '--'.")
  if ([...title].length > MAX_SAVED_LABEL_TITLE_CHARS) {
    throw new Error(`Label title must be at most ${MAX_SAVED_LABEL_TITLE_CHARS} characters.`)
  }
  return title
}

const parseCustomEmojiReaction = (raw: string): tl.RawReactionCustomEmoji => {
  const id = raw.slice(CUSTOM_EMOJI_PREFIX.length)
  if (!UINT64_RE.test(id)) throw new Error("Custom emoji tag must use custom:<document-id> with a positive integer ID.")
  const documentId = Long.fromString(id)
  if (documentId.toString() !== id) {
    throw new Error("Custom emoji document ID is out of range.")
  }
  return { _: "reactionCustomEmoji", documentId }
}

/**
 * Resolve a user-supplied tag into a Telegram reaction:
 * - `custom:<document-id>` selects a Telegram custom emoji
 * - an existing Saved Messages label title resolves to that label's reaction
 * - otherwise it is normalized as a standard emoji reaction
 */
export const resolveTagReaction = (
  input: string,
  existingTags: ReadonlyArray<tl.RawSavedReactionTag>,
): TagReaction => {
  const trimmed = validateTagInput(input)
  if (trimmed.startsWith(CUSTOM_EMOJI_PREFIX)) return parseCustomEmojiReaction(trimmed)

  const validExisting = existingTags.filter((tag) => isTagReaction(tag.reaction))
  const exactTitle = validExisting.filter((tag) => tag.title?.trim() === trimmed)
  if (exactTitle.length === 1) return exactTitle[0]!.reaction as TagReaction
  if (exactTitle.length > 1) {
    throw new Error(`Multiple Saved Messages labels are named "${escapeTerminalText(trimmed)}". Pass the emoji instead.`)
  }

  const lower = trimmed.toLowerCase()
  const foldTitle = validExisting.filter((tag) => tag.title?.trim().toLowerCase() === lower)
  if (foldTitle.length === 1) return foldTitle[0]!.reaction as TagReaction
  if (foldTitle.length > 1) {
    throw new Error(`Multiple Saved Messages labels match "${escapeTerminalText(trimmed)}". Pass the emoji instead.`)
  }

  const normalized = normalizeEmojiReaction(trimmed)
  if (!normalized) throw new Error("Tag cannot be empty.")
  return { _: "reactionEmoji", emoticon: normalized }
}

export const parseSavedDeleteArgs = (tokens: readonly string[]): Extract<SavedCommand, { action: "delete" }> => {
  for (const token of tokens) {
    if (token.startsWith("--")) throw new Error(`Unknown option: ${token}`)
  }
  if (tokens.length === 0) throw new Error("Usage: buddytg saved delete <message-id> [message-id...]")
  const seen = new Set<number>()
  const messageIds: number[] = []
  for (const token of tokens) {
    const id = parsePositive("message-id", token, 2 ** 31 - 1)
    if (!seen.has(id)) {
      seen.add(id)
      messageIds.push(id)
    }
  }
  if (messageIds.length > MAX_SAVED_DELETE_IDS) {
    throw new Error(`At most ${MAX_SAVED_DELETE_IDS} message IDs can be deleted in one command.`)
  }
  return { action: "delete", messageIds }
}

export const parseSavedLabelArgs = (tokens: readonly string[]): Extract<SavedCommand, { action: "label" }> => {
  const { values, positional } = parseTokens(
    tokens,
    new Set(["--title", "--remove"]),
    new Set(["--replace", "--clear"]),
  )
  const usage =
    "Usage: buddytg saved label <message-id> <tag> [--title <name>] [--replace] | --remove <tag> | --clear"
  if (positional.length === 0) throw new Error(usage)
  const messageId = parsePositive("message-id", positional[0], 2 ** 31 - 1)
  const hasClear = values.has("--clear")
  const hasRemove = values.has("--remove")
  const hasReplace = values.has("--replace")
  const hasTitle = values.has("--title")

  if (hasClear) {
    if (hasRemove || hasReplace || hasTitle || positional.length > 1) {
      throw new Error("--clear cannot be combined with a tag, --remove, --replace, or --title.")
    }
    return { action: "label", mode: "clear", messageId }
  }

  if (hasRemove) {
    if (hasReplace || hasTitle || positional.length > 1) {
      throw new Error("--remove cannot be combined with a positional tag, --replace, or --title.")
    }
    const raw = values.get("--remove")
    if (raw === undefined) throw new Error("--remove requires a tag.")
    return { action: "label", mode: "remove", messageId, tag: validateTagInput(raw) }
  }

  if (positional.length !== 2) throw new Error(usage)
  const tag = validateTagInput(positional[1]!)
  let title: string | undefined
  if (hasTitle) {
    const rawTitle = values.get("--title")
    if (rawTitle === undefined) throw new Error("--title requires a label name.")
    title = validateLabelTitle(rawTitle)
  }
  return { action: "label", mode: "add", messageId, tag, title, replace: hasReplace }
}

export const parseSavedLabelsArgs = (tokens: readonly string[]): Extract<SavedCommand, { action: "labels" }> => {
  if (tokens.length === 0) return { action: "labels", mode: "list" }
  const [sub, ...rest] = tokens
  if (sub === "rename") {
    if (rest.length < 2) throw new Error("Usage: buddytg saved labels rename <tag> <title>")
    return {
      action: "labels",
      mode: "rename",
      tag: validateTagInput(rest[0]!),
      title: validateLabelTitle(rest.slice(1).join(" ")),
    }
  }
  if (sub === "unname") {
    if (rest.length !== 1) throw new Error("Usage: buddytg saved labels unname <tag>")
    return { action: "labels", mode: "unname", tag: validateTagInput(rest[0]!) }
  }
  throw new Error("Usage: buddytg saved labels [rename <tag> <title> | unname <tag>]")
}

export const parseSavedCommand = (tokens: readonly string[]): SavedCommand => {
  const [sub, ...rest] = tokens
  if (sub === "delete") return parseSavedDeleteArgs(rest)
  if (sub === "label") return parseSavedLabelArgs(rest)
  if (sub === "labels") return parseSavedLabelsArgs(rest)
  if (sub === "archive") return parseArchiveArgs(rest)
  if (sub === "archived") return parseArchivedArgs(rest)
  throw new Error(
    "Usage: buddytg saved <delete|label|labels|archive|archived> ... (run `buddytg` for full usage)",
  )
}

export const savedMessageTags = (message: Message): string[] => {
  if (message.chat.type !== "user" || !message.chat.isSelf) return []
  const result: string[] = []
  for (const reaction of message.reactions?.reactions ?? []) {
    const formatted = formatTagReaction(reaction.raw.reaction)
    if (formatted) result.push(formatted)
  }
  return result
}

export const mergeTagReactions = (
  current: ReadonlyArray<TagReaction>,
  next: TagReaction,
): { readonly reactions: TagReaction[]; readonly changed: boolean } => {
  const nextKey = tagReactionKey(next)
  if (current.some((existing) => tagReactionKey(existing) === nextKey)) {
    return { reactions: [...current], changed: false }
  }
  return { reactions: [...current, next], changed: true }
}

export const removeTagReaction = (
  current: ReadonlyArray<TagReaction>,
  target: TagReaction,
): { readonly reactions: TagReaction[]; readonly removed: boolean } => {
  const targetKey = tagReactionKey(target)
  const remaining = current.filter((existing) => tagReactionKey(existing) !== targetKey)
  return { reactions: remaining, removed: remaining.length !== current.length }
}

const mapTagError = (error: TelegramError): TelegramError => {
  if (error.rpcText === "REACTION_INVALID") {
    return new TelegramError({
      rpcText: error.rpcText,
      message:
        "Invalid Telegram reaction tag. Use a standard Telegram reaction emoji (for example ❤️, 🔥, 👍, 🎉, ⚡, 🏆), custom:<document-id>, or an existing label name from `buddytg saved labels`.",
      authored: true,
    })
  }
  if (error.rpcText === "PREMIUM_ACCOUNT_REQUIRED") {
    return new TelegramError({
      rpcText: error.rpcText,
      message: "Telegram Premium is required for Saved Messages labels.",
      authored: true,
    })
  }
  if (error.rpcText === "REACTIONS_TOO_MANY") {
    return new TelegramError({
      rpcText: error.rpcText,
      message: "That saved message already has the maximum number of labels. Use --remove or --replace first.",
      authored: true,
    })
  }
  return error
}

export const fetchSavedTags = (client: TelegramClient) =>
  tg(async (): Promise<tl.RawSavedReactionTag[]> => {
    const res = await client.call({ _: "messages.getSavedReactionTags", hash: Long.ZERO })
    return res._ === "messages.savedReactionTags" ? res.tags : []
  })

/**
 * Verify every requested message ID actually belongs to Saved Messages before
 * mutating or deleting anything. Telegram's `messages.deleteMessages` is not
 * peer-scoped for private chats, so this check prevents deleting a message
 * from another conversation.
 */
const fetchOwnedSavedMessages = (client: TelegramClient, ids: ReadonlyArray<number>) =>
  Effect.gen(function* () {
    const selfId = client.storage.self.getCached()?.userId ?? (yield* tg(() => client.getMe())).id
    const fetched = yield* tg(() => client.getMessages("me", [...ids]))
    const verified: Message[] = []
    const missing: number[] = []
    for (let index = 0; index < ids.length; index += 1) {
      const msg = fetched[index]
      if (msg && msg.chat.type === "user" && msg.chat.isSelf && msg.chat.id === selfId) {
        verified.push(msg)
      } else {
        missing.push(ids[index]!)
      }
    }
    if (missing.length > 0) {
      return yield* new TelegramError({
        message: `Message(s) not found in Saved Messages: ${missing.join(", ")}. Nothing changed.`,
        authored: true,
      })
    }
    return verified
  })

export const deleteSavedMessages = Effect.fn("deleteSavedMessages")(function* (
  options: Extract<SavedCommand, { action: "delete" }>,
) {
  const client = yield* makeAuthedClient
  const messages = yield* fetchOwnedSavedMessages(client, options.messageIds)
  // Telegram has no undo, so the local copy is written before anything is deleted.
  const now = new Date()
  const archive = yield* appendArchive(
    archiveDirectory(),
    messages.map((message) => archiveRecord(message, now, now)),
  )
  yield* tg(() => client.deleteMessagesById("me", [...options.messageIds]))
  yield* saveSession(client)
  const count = options.messageIds.length
  yield* Console.log(
    `Deleted ${count} saved message${count === 1 ? "" : "s"} (${options.messageIds.join(", ")}). A copy is kept in ${escapeTerminalText(archive)}.`,
  )
}, Effect.scoped)

const setMessageTags = (client: TelegramClient, messageId: number, reactions: ReadonlyArray<TagReaction>) =>
  tg(() =>
    client.call({
      _: "messages.sendReaction",
      peer: { _: "inputPeerSelf" },
      msgId: messageId,
      reaction: [...reactions],
    }),
  ).pipe(Effect.mapError(mapTagError))

const updateSavedTagTitle = (client: TelegramClient, reaction: TagReaction, title: string | undefined) =>
  tg(() =>
    client.call({
      _: "messages.updateSavedReactionTag",
      reaction,
      ...(title === undefined ? {} : { title }),
    }),
  ).pipe(Effect.mapError(mapTagError))

export const labelSavedMessage = Effect.fn("labelSavedMessage")(function* (
  options: Extract<SavedCommand, { action: "label" }>,
) {
  const client = yield* makeAuthedClient
  const [target] = yield* fetchOwnedSavedMessages(client, [options.messageId])
  const current: TagReaction[] = (target!.reactions?.reactions ?? [])
    .map((r) => r.raw.reaction)
    .filter(isTagReaction)

  if (options.mode === "clear") {
    if (current.length > 0) {
      yield* setMessageTags(client, options.messageId, [])
    }
    yield* saveSession(client)
    yield* Console.log(
      current.length > 0
        ? `Cleared ${current.length} label${current.length === 1 ? "" : "s"} from saved message ${options.messageId}.`
        : `Saved message ${options.messageId} has no labels.`,
    )
    return
  }

  const existingTags = yield* fetchSavedTags(client)
  const reaction = yield* Effect.try({
    try: () => resolveTagReaction(options.tag, existingTags),
    catch: (error) => new TelegramError({ message: error instanceof Error ? error.message : String(error) }),
  })
  const formatted = formatTagReaction(reaction) ?? options.tag

  if (options.mode === "remove") {
    const { reactions: remaining, removed } = removeTagReaction(current, reaction)
    if (!removed) {
      return yield* new TelegramError({
        message: `Label ${escapeTerminalText(formatted)} is not on saved message ${options.messageId}.`,
        authored: true,
      })
    }
    yield* setMessageTags(client, options.messageId, remaining)
    yield* saveSession(client)
    yield* Console.log(`Removed label ${escapeTerminalText(formatted)} from saved message ${options.messageId}.`)
    return
  }

  const next = options.replace
    ? { reactions: [reaction], changed: current.length !== 1 || tagReactionKey(current[0]!) !== tagReactionKey(reaction) }
    : mergeTagReactions(current, reaction)

  if (next.changed) {
    yield* setMessageTags(client, options.messageId, next.reactions)
  }
  if (options.title !== undefined) {
    const named = updateSavedTagTitle(client, reaction, options.title)
    // The label is already on the message here, so this failure must not read as "nothing changed".
    yield* next.changed
      ? named.pipe(Effect.mapError((error) => new TelegramError({
          message: `The label is on saved message ${options.messageId}, but it was not named. ${error._tag === "TelegramError" && error.authored ? error.message : `Telegram said: ${error._tag === "TelegramError" && error.rpcText ? error.rpcText : "no reason given"}`}`,
          authored: true,
          partial: true,
        })))
      : named
  }
  yield* saveSession(client)

  const labelDisplay =
    options.title !== undefined
      ? `${escapeTerminalText(formatted)} ("${escapeTerminalText(options.title)}")`
      : escapeTerminalText(formatted)
  if (!next.changed && options.title === undefined) {
    yield* Console.log(`Saved message ${options.messageId} already has label ${labelDisplay}.`)
  } else {
    yield* Console.log(`Labeled saved message ${options.messageId} with ${labelDisplay}.`)
  }
}, Effect.scoped)

export const manageSavedLabels = Effect.fn("manageSavedLabels")(function* (
  options: Extract<SavedCommand, { action: "labels" }>,
) {
  const client = yield* makeAuthedClient
  const existingTags = yield* fetchSavedTags(client)

  if (options.mode === "list") {
    yield* saveSession(client)
    const rows = existingTags
      .map((tag) => {
        const formatted = formatTagReaction(tag.reaction)
        if (!formatted) return undefined
        return {
          tag: formatted,
          ...(tag.title ? { title: tag.title } : {}),
          count: tag.count,
        }
      })
      .filter((row): row is NonNullable<typeof row> => row !== undefined)
    if (rows.length === 0) {
      yield* Console.log("No Saved Messages labels.")
      return
    }
    for (const row of rows) yield* Console.log(safeJson(row))
    return
  }

  const reaction = yield* Effect.try({
    try: () => resolveTagReaction(options.tag, existingTags),
    catch: (error) => new TelegramError({ message: error instanceof Error ? error.message : String(error) }),
  })
  const formatted = formatTagReaction(reaction) ?? options.tag

  if (options.mode === "rename") {
    yield* updateSavedTagTitle(client, reaction, options.title)
    yield* saveSession(client)
    yield* Console.log(
      `Named Saved Messages label ${escapeTerminalText(formatted)} as "${escapeTerminalText(options.title)}".`,
    )
    return
  }

  yield* updateSavedTagTitle(client, reaction, undefined)
  yield* saveSession(client)
  yield* Console.log(`Cleared label name for ${escapeTerminalText(formatted)}.`)
}, Effect.scoped)

export const runSavedCommand = (command: SavedCommand) => {
  switch (command.action) {
    case "delete":
      return deleteSavedMessages(command)
    case "label":
      return labelSavedMessage(command)
    case "labels":
      return manageSavedLabels(command)
    case "archive":
    case "archived":
      return runArchiveCommand(command)
  }
}
