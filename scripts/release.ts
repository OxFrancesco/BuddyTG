/**
 * Builds the four release archives and SHA256SUMS into dist/release.
 * site/public/install.sh downloads exactly these names, so change them together.
 */
import { $ } from "bun"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { VERSION } from "../src/version"

const root = join(import.meta.dir, "..")
const out = join(root, "dist", "release")
/** x64 uses Bun's baseline build, so processors without AVX2 work too. */
const TARGETS = {
  "darwin-arm64": "bun-darwin-arm64",
  "darwin-x64": "bun-darwin-x64-baseline",
  "linux-arm64": "bun-linux-arm64",
  "linux-x64": "bun-linux-x64-baseline",
} as const

const tag = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined
if (tag !== undefined && tag !== `v${VERSION}`) throw new Error(`Tag ${tag} does not match package.json version ${VERSION}`)

await rm(out, { recursive: true, force: true })
const sums = await Promise.all(
  Object.entries(TARGETS).map(async ([name, target]) => {
    const directory = join(out, name)
    await $`mkdir -p ${directory}`
    await $`bun build ${join(root, "src/cli.ts")} --compile --minify --no-compile-autoload-dotenv --no-compile-autoload-bunfig --target=${target} --outfile ${join(directory, "buddytg")}`.cwd(root).quiet()
    const archive = `buddytg-${name}.tar.gz`
    await $`tar -czf ${join(out, archive)} -C ${directory} buddytg`
    await rm(directory, { recursive: true })
    const hash = new Bun.CryptoHasher("sha256").update(await Bun.file(join(out, archive)).arrayBuffer()).digest("hex")
    return `${hash}  ${archive}`
  }),
)
await Bun.write(join(out, "SHA256SUMS"), `${sums.sort().join("\n")}\n`)
console.log(`BuddyTG ${VERSION}\n${sums.join("\n")}`)
