/** Serves dist/ with the headers Cloudflare will send, so a blocked script or font shows up here first. */
import { join } from "node:path"

const dist = join(import.meta.dir, "dist")
const headers = Object.fromEntries(
  (await Bun.file(join(dist, "_headers")).text())
    .split("\n")
    .filter((line) => /^\s+\S+:/.test(line))
    .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]),
)
delete headers["Strict-Transport-Security"]

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 4820),
  async fetch(request) {
    const path = new URL(request.url).pathname
    const file = Bun.file(join(dist, path === "/" ? "index.html" : path.includes(".") ? path : `${path}.html`))
    return (await file.exists()) ? new Response(file, { headers }) : new Response("Not found", { status: 404, headers })
  },
})
console.log(`BuddyTG site on ${server.url}`)
