/** The page must only name commands and tools that exist. Reads the same help the CLI prints. */
import { COMMANDS, findCommand } from "../src/help"
import { buildServer } from "../src/mcp/tools"

const copy = await Bun.file(new URL("copy.json", import.meta.url)).json()
const page = await Bun.file(new URL("page.blood", import.meta.url)).text()
const problems: string[] = []

const examples = new Set(COMMANDS.flatMap((command) => command.examples))
for (const { example } of copy.commands) if (!examples.has(example)) problems.push(`Not an example in src/help.ts: ${example}`)

for (const [, words] of `${JSON.stringify(copy)}\n${page}`.matchAll(/[`"]buddytg ([a-z][^`"\\]*)/g)) {
  if (!findCommand(words!.split(" ").filter((word) => word !== "help"))) problems.push(`Unknown command: buddytg ${words}`)
}

const registered = new Set<string>()
const server = buildServer(async () => "", { localFiles: true, readMessages: true })
for (const name of Object.keys((server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools)) registered.add(name)
const listed = new Set<string>(copy.tool_groups.flatMap((group: { tools: Array<{ name: string }> }) => group.tools.map((tool) => tool.name)))
for (const name of registered.symmetricDifference(listed)) problems.push(registered.has(name) ? `Tool missing from the page: ${name}` : `Tool on the page that doesn't exist: ${name}`)

if (problems.length > 0) {
  console.error(problems.join("\n"))
  process.exit(1)
}
console.log(`ok: ${copy.commands.length} commands and ${listed.size} tools on the page exist`)
