import { randomUUID } from "node:crypto"
import { chmod, lstat, mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

export type JsonRecord = Record<string, unknown>
export const isRecord = (value: unknown): value is JsonRecord => typeof value === "object" && value !== null && !Array.isArray(value)

/** The file holds something other than a plain JSON object of the expected shape. It was not touched. */
export class JsonShapeError extends Error {}

/**
 * Edits another program's JSON settings: everything else in the file stays, the write is
 * atomic, and a file with comments or an unexpected shape is refused, never rewritten.
 * Returns false when there was nothing to change.
 */
export const editJsonFile = async (path: string, edit: (root: JsonRecord) => JsonRecord | undefined, options: { readonly dryRun?: boolean } = {}) => {
  // Dotfile managers symlink settings: write to the real file, not over the link.
  const target = await realpath(path).catch(async () => {
    if ((await lstat(path).catch(() => undefined))?.isSymbolicLink()) throw new Error("it links to a file that doesn't exist. Create that file first")
    return path
  })
  const current = await readFile(target, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })
  let root: unknown = {}
  try {
    if (current?.trim()) root = JSON.parse(current)
  } catch {
    throw new JsonShapeError(`${path} is not plain JSON`)
  }
  if (!isRecord(root)) throw new JsonShapeError(`${path} is not a JSON object`)
  const next = edit(root)
  if (next === undefined) return false
  if (options.dryRun) return true
  await mkdir(dirname(target), { recursive: true })
  const mode = current === undefined ? 0o600 : (await stat(target)).mode & 0o777
  const temporary = `${target}.${randomUUID()}.tmp`
  await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode, flag: "wx" })
  await chmod(temporary, mode)
  await rename(temporary, target)
  return true
}
