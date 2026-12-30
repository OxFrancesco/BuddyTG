import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { Console, Effect, Schema } from "effect"
import { editJsonFile, isRecord, JsonShapeError, type JsonRecord } from "./json-file"
import { selfCommand, shellLine, splitShell } from "./self-command"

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

const hookCommand = () => {
  const self = selfCommand("hook", "permission")
  return shellLine([self.command, ...self.args])
}
/** `ask` stops waiting after 540 seconds, so the agent must allow a little more. */
const entry = () => ({ hooks: [{ type: "command", command: hookCommand(), timeout: 600 }] })

const isOurs = (hook: unknown): hook is JsonRecord & { command: string } =>
  isRecord(hook) && typeof hook.command === "string" && /\b(buddytg|cli\.ts)['"]? hook permission\s*$/.test(hook.command)

/** True when the program or checkout it names is gone. A command that works, or that needs a shell to read, is never replaced. */
const isBroken = (command: string) => {
  const words = splitShell(command)
  if (!words) return false
  const cwd = words.find((word) => word.startsWith("--cwd="))?.slice("--cwd=".length)
  return [words[0], cwd].some((path) => path?.startsWith("/") && !existsSync(path))
}

const coversEveryTool = (group: JsonRecord) => group.matcher === undefined || group.matcher === "" || group.matcher === "*"

export interface HookChange {
  readonly kind: "added" | "repaired" | "present"
  /** The matcher of a hook that covers only some tools. */
  readonly onlyFor?: string
}

/** Adds BuddyTG's PermissionRequest hook, or repairs the one whose program is gone. */
export const planHook = (root: JsonRecord): { readonly change: HookChange; readonly next?: JsonRecord } => {
  const hooks = root.hooks ?? {}
  if (!isRecord(hooks)) throw new JsonShapeError("`hooks` is not an object")
  const requests: unknown = hooks.PermissionRequest ?? []
  if (!Array.isArray(requests)) throw new JsonShapeError("`hooks.PermissionRequest` is not a list")
  const withRequests = (next: unknown[]) => ({ ...root, hooks: { ...hooks, PermissionRequest: next } })

  const ours = requests.filter((group): group is JsonRecord => isRecord(group) && Array.isArray(group.hooks) && group.hooks.some(isOurs))
  if (ours.length === 0) return { change: { kind: "added" }, next: withRequests([...requests, entry()]) }

  let repaired = false
  const next = requests.map((group: unknown) => {
    if (!isRecord(group) || !Array.isArray(group.hooks)) return group
    return { ...group, hooks: group.hooks.map((hook: unknown) => {
      if (!isOurs(hook) || !isBroken(hook.command)) return hook
      repaired = true
      return { ...hook, command: hookCommand() }
    }) }
  })
  // A second, unlimited hook would ask twice for the same action, so a limited one is only reported.
  const change: HookChange = {
    kind: repaired ? "repaired" : "present",
    ...(ours.some(coversEveryTool) ? {} : { onlyFor: String(ours[0]!.matcher) }),
  }
  return repaired ? { change, next: withRequests(next) } : { change }
}

export const hookAdd = Effect.fn("hookAdd")(function* (options: HookAddOptions) {
  const agent = AGENTS[options.agent]
  const path = agent.path()
  const shown = JSON.stringify({ hooks: { PermissionRequest: [entry()] } }, null, 2)
  let change: HookChange = { kind: "present" }
  yield* Effect.tryPromise({
    try: () => editJsonFile(path, (root) => {
      const plan = planHook(root)
      change = plan.change
      return plan.next
    }, { dryRun: options.print }),
    catch: (error) => new HookAddError({
      message: error instanceof JsonShapeError
        ? `${error.message}, so ${path} was left unchanged. Add this yourself:\n${shown}`
        : `Could not change ${path}: ${error instanceof Error ? error.message : String(error)}`,
    }),
  })
  const { kind, onlyFor } = change as HookChange
  const limit = onlyFor === undefined ? "" : `\nIt covers only: ${onlyFor}. Remove \`matcher\` from that hook to cover every tool.`
  if (kind === "present") return yield* Console.log(`${agent.label} already sends ${onlyFor === undefined ? "its" : "some"} approvals to Telegram (${path}).${limit}`)
  if (options.print) return yield* Console.log((kind === "added" ? `Would add this to ${path}:\n${shown}` : `Would repair the hook in ${path}. Its new command:\n${hookCommand()}`) + limit)
  yield* Console.log(`${kind === "added" ? "Added" : "Repaired"} Telegram approvals in ${agent.label} (${path}). ${agent.next}${limit}`)
})
