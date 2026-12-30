import { homedir } from "node:os"
import { join } from "node:path"
import { Console, Effect, Schema } from "effect"
import { editJsonFile, isRecord, JsonShapeError } from "../json-file"
import { selfCommand, shellLine, type SelfCommand } from "../self-command"

export class McpClientError extends Schema.TaggedError<McpClientError>()("McpClientError", {
  message: Schema.String,
}) {}

const NAME = "buddytg"

interface CliClient {
  readonly kind: "cli"
  readonly label: string
  readonly executable: string
  readonly argv: (server: SelfCommand) => ReadonlyArray<string>
  readonly remove?: string
}

interface FileClient {
  readonly kind: "file"
  readonly label: string
  readonly path: () => string
}

export const CLIENTS: Readonly<Record<string, CliClient | FileClient>> = {
  claude: {
    kind: "cli",
    label: "Claude Code",
    executable: "claude",
    argv: (server) => ["mcp", "add", "--scope", "user", NAME, "--", server.command, ...server.args],
    remove: `claude mcp remove --scope user ${NAME}`,
  },
  codex: {
    kind: "cli",
    label: "Codex",
    executable: "codex",
    argv: (server) => ["mcp", "add", NAME, "--", server.command, ...server.args],
  },
  cursor: { kind: "file", label: "Cursor", path: () => join(homedir(), ".cursor", "mcp.json") },
  vscode: {
    kind: "cli",
    label: "VS Code",
    executable: "code",
    argv: (server) => ["--add-mcp", JSON.stringify({ name: NAME, command: server.command, args: server.args })],
  },
}

export interface McpAddOptions {
  readonly client: string
  readonly print: boolean
}

export const parseMcpAddArgs = (tokens: ReadonlyArray<string>): McpAddOptions => {
  const names = tokens.filter((token) => token !== "--print")
  const client = names[0]
  if (client === undefined || names.length > 1) throw new Error("Usage: buddytg mcp add <claude|codex|cursor|vscode> [--print]")
  if (!Object.hasOwn(CLIENTS, client)) {
    throw new Error(`Unknown client: ${client}. Use claude, codex, cursor or vscode. For another client, run \`buddytg mcp config\`.`)
  }
  return { client, print: names.length !== tokens.length }
}

export const configJson = (server: SelfCommand = selfCommand("mcp")) => JSON.stringify({ mcpServers: { [NAME]: server } }, null, 2)

const addToFile = (path: string, server: SelfCommand, dryRun: boolean) =>
  editJsonFile(path, (root) => {
    const servers = root.mcpServers ?? {}
    if (!isRecord(servers)) throw new JsonShapeError("`mcpServers` is not an object")
    const existing = servers[NAME] ?? {}
    if (!isRecord(existing)) throw new JsonShapeError(`\`mcpServers.${NAME}\` is not an object`)
    if (existing.url !== undefined) throw new JsonShapeError(`${path} already has a remote ${NAME} server`)
    // Settings such as `env` belong to the person.
    return { ...root, mcpServers: { ...servers, [NAME]: { ...existing, ...server } } }
  }, { dryRun })

export const mcpAdd = Effect.fn("mcpAdd")(function* (options: McpAddOptions) {
  const client = CLIENTS[options.client]!
  const server = selfCommand("mcp")

  if (client.kind === "file") {
    const path = client.path()
    yield* Effect.tryPromise({
      try: () => addToFile(path, server, options.print),
      catch: (error) => new McpClientError({
        message: error instanceof JsonShapeError
          ? `${error.message}, so ${path} was left unchanged. Add this yourself:\n${configJson(server)}`
          : `Could not write ${path}: ${error instanceof Error ? error.message : String(error)}`,
      }),
    })
    if (options.print) return yield* Console.log(`Would add this to ${path}:\n${configJson(server)}`)
    return yield* Console.log(`Added BuddyTG to ${client.label} (${path}). Restart ${client.label} to use it.`)
  }

  const argv = client.argv(server)
  const shown = shellLine([client.executable, ...argv])
  if (options.print) return yield* Console.log(`Would run:\n${shown}`)
  const executable = Bun.which(client.executable)
  if (!executable) {
    return yield* new McpClientError({ message: `\`${client.executable}\` is not on your PATH. Install ${client.label}'s command, then run:\n${shown}` })
  }
  const result = yield* Effect.tryPromise({
    try: async () => {
      const child = Bun.spawn([executable, ...argv], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
      return { code, output: `${stdout}\n${stderr}`.trim() }
    },
    catch: (error) => new McpClientError({ message: `Could not run ${client.executable}: ${error instanceof Error ? error.message : String(error)}` }),
  })
  if (result.code !== 0 && /already exists/i.test(result.output)) {
    return yield* Console.log(`BuddyTG is already in ${client.label}.${client.remove ? ` To replace it, run this first:\n${client.remove}` : ""}`)
  }
  if (result.code !== 0) {
    return yield* new McpClientError({ message: `${client.label} refused it:\n${result.output}\n\nThe command was:\n${shown}` })
  }
  yield* Console.log(`Added BuddyTG to ${client.label}. Start a new session to use it.`)
})
