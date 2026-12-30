import type { Peer, TelegramClient } from "@mtcute/bun"
import { Console, Effect, Redacted, Runtime, Schema } from "effect"
import { askViaTelegram, type AskOptions } from "./ask"
import { botApi, BotMessage, decodeChatId, KC_BOT_TOKEN, KC_CHAT_ID } from "./bot"
import { Keychain } from "./keychain"
import { revealLine, revealText } from "./permission-hook"
import { tg } from "./telegram"

export const KC_APPROVE_SENDS = "approve-sends"
const APPROVAL_TIMEOUT_SECONDS = 540
export const NOT_APPROVED_EXIT_CODE = 3
/** Telegram allows 4096 characters per message; keep room for the part counter. */
const PART_LENGTH = 3_800

export class SendApprovalError extends Schema.TaggedError<SendApprovalError>()("SendApprovalError", {
  message: Schema.String,
}) {
  /** Lets a parent process tell "the owner said no, nothing was sent" from an unknown failure. */
  override readonly [Runtime.errorExitCode] = NOT_APPROVED_EXIT_CODE
}

const compiled = import.meta.url.includes("$bunfs") || import.meta.url.includes("~BUN")

/** Split without cutting a surrogate pair, so every character reaches the owner. */
export const splitForTelegram = (text: string, size = PART_LENGTH) => {
  const parts: string[] = []
  let part = ""
  for (const character of text) {
    if (part.length + character.length > size) {
      parts.push(part)
      part = ""
    }
    part += character
  }
  return [...parts, part]
}

/**
 * The bot comes only from the secret store: a token, chat or API address from the
 * environment would let the process that wants to send approve itself.
 */
const approvalBot = Effect.gen(function* () {
  const keychain = yield* Keychain
  const token = yield* keychain.get(KC_BOT_TOKEN)
  const chat = yield* keychain.get(KC_CHAT_ID)
  if (!token || !chat) {
    return yield* new SendApprovalError({
      message: "Approvals need your bot. Run `buddytg bot login`, then `buddytg notify \"Ready\"`. Nothing was sent.",
    })
  }
  if (compiled && process.env.BUDDYTG_BOT_API_ORIGIN?.trim()) {
    return yield* new SendApprovalError({ message: "BUDDYTG_BOT_API_ORIGIN cannot be set for an approval. Nothing was sent." })
  }
  return { token, chatId: chat }
})

/** Ask with buttons only. Succeeds when the owner taps the first button; fails on anything else. */
export const requireTap = Effect.fn("requireTap")(function* (options: {
  readonly text: string
  readonly yes: string
  readonly no: string
  readonly timeoutSeconds?: number
}) {
  const bot = yield* approvalBot
  const parts = splitForTelegram(options.text)
  // Runs once this prompt is next in line, so the parts of two requests never mix.
  const beforePrompt = Effect.gen(function* () {
    const chatId = yield* decodeChatId(bot.chatId)
    for (const [index, part] of parts.slice(0, -1).entries()) {
      yield* botApi(bot.token, "sendMessage", {
        chat_id: chatId,
        text: `(${index + 1}/${parts.length})\n${part}`,
        link_preview_options: { is_disabled: true },
      }, BotMessage, { timeoutMs: 15_000 })
    }
  })
  const ask: AskOptions = {
    question: parts.length === 1 ? parts[0]! : `(${parts.length}/${parts.length})\n${parts.at(-1)}`,
    choices: [{ value: "yes", label: options.yes }, { value: "no", label: options.no }],
    timeoutSeconds: options.timeoutSeconds ?? APPROVAL_TIMEOUT_SECONDS,
    silent: false,
  }
  const answer = yield* askViaTelegram(ask, { buttonsOnly: true, waitForTurn: true, bot, beforePrompt }).pipe(
    Effect.mapError((error) => new SendApprovalError({ message: `Not approved: ${error.message} Nothing was sent.` })),
  )
  if (answer !== "yes") return yield* new SendApprovalError({ message: "Declined in Telegram. Nothing was sent." })
})

export const approvalsOn = Effect.gen(function* () {
  const stored = yield* (yield* Keychain).get(KC_APPROVE_SENDS)
  return stored !== null && Redacted.value(stored).trim() === "on"
})

/** Saved Messages and the owner's own bot reach nobody else. */
export const reachesOthers = (peer: Pick<Peer, "id"> & { readonly isSelf?: boolean }, botToken: string | undefined) =>
  peer.isSelf !== true && String(peer.id) !== botToken?.split(":")[0]

export const describeRecipient = (peer: Peer) => {
  const username = peer.username ? ` (@${revealLine(peer.username)})` : ""
  const kind = peer.type === "chat" ? peer.chatType : peer.isBot ? "bot" : "user"
  return `${revealLine(peer.displayName)}${username} [${kind}, id ${peer.id}]`
}

/** True when this peer is somebody else and the owner turned approvals on. */
export const needsApproval = Effect.fn("needsApproval")(function* (peer: Peer) {
  if (!(yield* approvalsOn)) return false
  const token = yield* (yield* Keychain).get(KC_BOT_TOKEN)
  return reachesOthers(peer.type === "user" ? peer : { id: peer.id }, token ? Redacted.value(token) : undefined)
})

/** Call right before a send, edit or pin, with the text exactly as Telegram will get it. */
export const approveSend = Effect.fn("approveSend")(function* (
  client: TelegramClient,
  peer: Parameters<TelegramClient["getPeer"]>[0],
  action: string,
  message?: string,
) {
  if (!(yield* approvalsOn)) return
  const recipient = yield* tg(() => client.getPeer(peer))
  if (!(yield* needsApproval(recipient))) return
  yield* requireTap({
    text: [
      `✉️ ${action}`,
      "",
      `To: ${describeRecipient(recipient)}`,
      ...(message === undefined ? [] : ["", revealText(message)]),
    ].join("\n"),
    yes: "Send",
    no: "Don't send",
  })
})

/** `buddytg approvals [on|off]`. Turning them off is itself approved in Telegram. */
export const approvals = Effect.fn("approvals")(function* (action: string | undefined) {
  const keychain = yield* Keychain
  const on = yield* approvalsOn
  if (action === undefined) return yield* Console.log(`Approvals are ${on ? "on" : "off"}.`)
  if (action === "on") {
    yield* approvalBot
    yield* keychain.set(KC_APPROVE_SENDS, Redacted.make("on"))
    return yield* Console.log("Approvals are on. Messages to anyone else wait for your tap in Telegram.")
  }
  if (on) {
    yield* requireTap({ text: "⚠️ Turn off send approvals?\n\nAgents could then send Telegram messages without asking you.", yes: "Turn off", no: "Keep on" })
  }
  yield* keychain.delete(KC_APPROVE_SENDS)
  yield* Console.log("Approvals are off.")
})

export const parseApproveArgs = (args: ReadonlyArray<string>) => {
  if (args.length === 0) return APPROVAL_TIMEOUT_SECONDS
  const seconds = Number(args[1])
  if (args.length !== 2 || args[0] !== "--timeout" || !Number.isInteger(seconds) || seconds < 5 || seconds > 3_600) {
    throw new Error("Usage: buddytg approve [--timeout <5-3600 seconds>] < text")
  }
  return seconds
}

/** `buddytg approve`: shows stdin to the owner. Exit 0 means tapped Send, anything else means no. */
export const approveStdin = Effect.fn("approveStdin")(function* (timeoutSeconds: number) {
  const text = (yield* Effect.promise(() => Bun.stdin.text())).trim()
  if (!text) return yield* new SendApprovalError({ message: "approve reads the text to show from stdin" })
  yield* requireTap({ text: revealText(text), yes: "Send", no: "Don't send", timeoutSeconds })
  yield* Console.log("approved")
})
