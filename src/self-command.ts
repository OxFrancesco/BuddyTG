import { realpathSync } from "node:fs"
import { PACKAGE_ROOT } from "../pi/runner"

/** A `bun build --compile` binary runs from Bun's virtual file system. */
export const isCompiled = Bun.main.startsWith("/$bunfs/")

export interface SelfCommand {
  readonly command: string
  readonly args: ReadonlyArray<string>
}

/**
 * How another program should start this same BuddyTG. An absolute path, because desktop
 * apps start MCP servers and hooks without the shell's PATH. The PATH entry wins over the
 * resolved file when both are the same program, so swapping a symlink on upgrade works.
 */
export const selfCommand = (...args: string[]): SelfCommand => {
  if (!isCompiled) return { command: process.execPath, args: [`--cwd=${PACKAGE_ROOT}`, "--no-env-file", "src/cli.ts", ...args] }
  const onPath = Bun.which("buddytg")
  const same = onPath !== null && realpathSync(onPath) === realpathSync(process.execPath)
  return { command: same ? onPath : process.execPath, args }
}

export const quoteShell = (word: string) => (/^[A-Za-z0-9_./:=@%+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)
export const shellLine = (words: ReadonlyArray<string>) => words.map(quoteShell).join(" ")
