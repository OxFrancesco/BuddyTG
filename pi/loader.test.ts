import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { loadExtensions } from "../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js"

test("native pi loader registers tools and command without Telegram access", async () => {
  const loaded = await loadExtensions([resolve(import.meta.dir, "index.ts")], process.cwd())
  expect(loaded.errors).toEqual([])
  expect(loaded.extensions).toHaveLength(1)
  const extension = loaded.extensions[0]
  expect([...extension!.tools.keys()].sort()).toEqual([
    "buddytg_chats",
    "buddytg_edit",
    "buddytg_history",
    "buddytg_pin",
    "buddytg_reply",
    "buddytg_saved_archive",
    "buddytg_saved_archived",
    "buddytg_saved_delete",
    "buddytg_saved_label",
    "buddytg_saved_labels",
    "buddytg_search",
    "buddytg_send",
    "buddytg_send_file",
    "buddytg_unread",
    "buddytg_whoami",
  ])
  expect(extension!.commands.has("buddytg")).toBe(true)
})
