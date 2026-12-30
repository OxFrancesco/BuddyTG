import { homedir } from "node:os"
import { join } from "node:path"
import { Console, Effect, Schema } from "effect"
import { editJsonFile, isRecord, JsonShapeError, type JsonRecord } from "./json-file"
import { selfCommand, shellLine } from "./self-command"

export class HookAddError extends Schema.TaggedError<HookAddError>()("HookAddError", {
  message: Schema.String,
}) {}

const AGENTS = {
  claude: {
    label: "Claude Code",
    path: () => join(process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude"), "settings.json"),
    next: "Start a new session to use it.",
  },
  codex: {
    label: "Codex",
    path: () => join(process.env.CODEX_HOME?.trim() || join(homedir(), ".codex"), "hooks.json"),
    next: "Open /hooks in Codex once to trust it.",
  },
} as const

export interface HookAddOptions {
  readonly agent: keyof typeof AGENTS
  readonly print: boolean
}

export const parseHookAddArgs = (tokens: ReadonlyArray<string>): HookAddOptions => {
  const names = tokens.filter((token) => token !== "--print")
  const [agent] = names
  if (names.length !== 1 || (agent !== "claude" && agent !== "codex")) throw new Error("Usage: buddytg hook add <claude|codex> [--print]")
  return { agent, print: names.length !== tokens.length }
}

/** `ask` stops waiting after 540 seconds, so the agent must allow a little more. */
const entry = () => {
  const self = selfCommand("hook", "permission")
  return { hooks: [{ type: "command", command: shellLine([self.command, ...self.args]), timeout: 600 }] }
}

const isOurs = (group: unknown) =>
  isRecord(group) && Array.isArray(group.hooks) && group.hooks.some((hook) => isRecord(hook) && typeof hook.command === "string" && /\bhook permission\s*$/.test(hook.command))

/** Adds one PermissionRequest hook, or returns undefined when BuddyTG's is already there. */
export const withPermissionHook = (root: JsonRecord): JsonRecord | undefined => {
  const hooks = root.hooks ?? {}
  if (!isRecord(hooks)) throw new JsonShapeError("`hooks` is not an object")
  const requests = hooks.PermissionRequest ?? []
  if (!Array.isArray(requests)) throw new JsonShapeError("`hooks.PermissionRequest` is not a list")
  if (requests.some(isOurs)) return undefined
  return { ...root, hooks: { ...hooks, PermissionRequest: [...requests, entry()] } }
}

export const hookAdd = Effect.fn("hookAdd")(function* (options: HookAddOptions) {
  const agent = AGENTS[options.agent]
  const path = agent.path()
  const shown = JSON.stringify({ hooks: { PermissionRequest: [entry()] } }, null, 2)
  if (options.print) return yield* Console.log(`Would add this to ${path}:\n${shown}`)
  const added = yield* Effect.tryPromise({
    try: () => editJsonFile(path, withPermissionHook),
    catch: (error) => new HookAddError({
      message: error instanceof JsonShapeError
        ? `${error.message}, so ${path} was left unchanged. Add this yourself:\n${shown}`
        : `Could not write ${path}: ${error instanceof Error ? error.message : String(error)}`,
    }),
  })
  yield* Console.log(added
    ? `Added Telegram approvals to ${agent.label} (${path}). ${agent.next}`
    : `${agent.label} already sends its approvals to Telegram (${path}).`)
})
