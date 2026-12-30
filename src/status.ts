import { Console, Effect } from "effect"
import { loadBotChatId, loadBotToken } from "./bot"
import { Keychain } from "./keychain"
import { approvalsOn } from "./send-approval"
import { KC_SESSION, loadApiCredentials } from "./telegram"
import { VERSION } from "./version"

/** Reads only the local secret store, so it is instant and never prints a stored value. */
export const status = Effect.fn("status")(function* (options: { readonly json: boolean }) {
  const keychain = yield* Keychain
  const account = (yield* loadApiCredentials) !== null && (yield* keychain.get(KC_SESSION)) !== null
  const token = (yield* loadBotToken) !== null
  // `notify` stores the chat ID, and approvals and `ask` need it.
  const bot = token && (yield* loadBotChatId) !== null
  const approvals = yield* approvalsOn
  if (options.json) return yield* Console.log(JSON.stringify({ version: VERSION, account, bot, approvals }))

  const rows = [
    ["Account", account ? "Logged in" : "Not logged in. Run `buddytg login`"],
    ["Bot", bot ? "Ready" : token ? "Not linked to you yet. Run `buddytg notify Ready`" : "Not set up. Run `buddytg bot login`"],
    ["Approvals", approvals ? "On. Messages to other people wait for your tap" : "Off. Agents can message people without asking. Run `buddytg approvals on`"],
    ["MCP", "Add it to an agent with `buddytg mcp add claude`"],
  ] as const
  yield* Console.log([`BuddyTG ${VERSION}`, "", ...rows.map(([name, text]) => `  ${name.padEnd(11)}${text}`)].join("\n"))
})
