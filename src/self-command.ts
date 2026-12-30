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

/** The words of a simple command, or undefined for anything only a shell can work out. */
export const splitShell = (line: string): string[] | undefined => {
  const words: string[] = []
  const word = /\s*((?:[^\s'"\\$`|&;<>()*?]|'[^']*'|"[^"\\$`]*")+)/y
  while (word.lastIndex < line.trimEnd().length) {
    const match = word.exec(line)
    if (!match) return undefined
    words.push(match[1]!.replace(/'([^']*)'|"([^"]*)"/g, (_, single, double) => single ?? double))
  }
  return words
}

export const quoteShell = (word: string) => (/^[A-Za-z0-9_./:=@%+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)
export const shellLine = (words: ReadonlyArray<string>) => words.map(quoteShell).join(" ")
