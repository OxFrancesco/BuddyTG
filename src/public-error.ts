/**
 * Which failures an agent may see.
 *
 * MCP and pi run the CLI as a child process and drop its stderr, because transport
 * errors can carry credentials. That also hid "not logged in" and "message not found".
 * So the parent passes a random nonce, and the CLI answers with one extra stderr line,
 * `<nonce> <json>`, only for text BuddyTG or Telegram's API wrote. Text from a chat
 * cannot forge that line, since it never sees the nonce.
 */
import { Predicate } from "effect"

export const ERROR_NONCE_ENV = "BUDDYTG_ERROR_NONCE"
const MAX_MESSAGE_CHARS = 600

/** Thrown inside an mtcute call when BuddyTG itself found the problem, before sending anything. */
export class PublicError extends Error {}

export interface PublicFailure {
  readonly message: string
  /** True only when the command stopped before it sent or changed anything. */
  readonly nothingSent: boolean
}

/** Every message of these is written in this repository, and they fail before any send. */
const AUTHORED = new Set(["UsageError", "NotLoggedInError", "InvalidCredentialsError"])

const text = (error: object) => (Predicate.hasProperty(error, "message") && typeof error.message === "string" ? error.message : "")

/** Telegram's refusal in words, from `rpcFields`. Never the raw error message, which can hold a proxy address. */
export const refusal = (error: object): string | undefined => {
  if (!Predicate.hasProperty(error, "rpcText") || typeof error.rpcText !== "string") return undefined
  const seconds = Predicate.hasProperty(error, "rpcSeconds") && typeof error.rpcSeconds === "number" ? error.rpcSeconds : undefined
  const code = error.rpcText.replace("%d", String(seconds ?? "N"))
  if (!/^[A-Z0-9_]{1,64}$/.test(code)) return undefined
  const wait = seconds !== undefined && code.includes("WAIT") ? ` Wait ${seconds} seconds before calling Telegram again.` : ""
  return `Telegram refused the request: ${code}.${wait}`
}

export const publicFailure = (error: unknown): PublicFailure | undefined => {
  if (!Predicate.isObject(error) || !Predicate.hasProperty(error, "_tag")) return undefined
  const message = text(error).slice(0, MAX_MESSAGE_CHARS)
  if (typeof error._tag !== "string" || !message) return undefined
  if (AUTHORED.has(error._tag)) return { message, nothingSent: true }
  if (Predicate.hasProperty(error, "authored") && error.authored === true) {
    return { message, nothingSent: !(Predicate.hasProperty(error, "partial") && error.partial === true) }
  }
  // Timeouts and answers: the question may already be in the chat.
  if (error._tag === "AskError") return { message, nothingSent: false }
  // `botApi` replaces transport errors, so this is Telegram's own description, such as an HTML parse error.
  if (error._tag === "BotError") return { message: `Telegram's Bot API: ${message}`, nothingSent: false }
  const refused = refusal(error)
  if (refused && (error._tag === "TelegramError" || error._tag === "FileTransferError")) return { message: refused, nothingSent: false }
  return undefined
}

export const encodeFailure = (nonce: string, failure: PublicFailure) => `${nonce} ${JSON.stringify(failure)}`

export const decodeFailure = (nonce: string, stderr: string): PublicFailure | undefined => {
  const line = stderr.split("\n").findLast((candidate) => candidate.startsWith(`${nonce} `))
  if (!line) return undefined
  try {
    const value: unknown = JSON.parse(line.slice(nonce.length + 1))
    if (!Predicate.isObject(value) || !Predicate.hasProperty(value, "message") || typeof value.message !== "string") return undefined
    return { message: value.message.slice(0, MAX_MESSAGE_CHARS), nothingSent: Predicate.hasProperty(value, "nothingSent") && value.nothingSent === true }
  } catch {
    return undefined
  }
}
