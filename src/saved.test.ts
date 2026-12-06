import { describe, expect, test } from "bun:test"
import { Long, type tl } from "@mtcute/core"
import {
  formatTagReaction,
  mergeTagReactions,
  normalizeEmojiReaction,
  parseSavedCommand,
  removeTagReaction,
  resolveTagReaction,
  type TagReaction,
} from "./saved"

const emoji = (emoticon: string): tl.RawReactionEmoji => ({ _: "reactionEmoji", emoticon })
const custom = (id: string): tl.RawReactionCustomEmoji => ({ _: "reactionCustomEmoji", documentId: Long.fromString(id) })
const savedTag = (reaction: TagReaction, title?: string, count = 1): tl.RawSavedReactionTag => ({
  _: "savedReactionTag",
  reaction,
  ...(title === undefined ? {} : { title }),
  count,
})

describe("parseSavedCommand", () => {
  test("parses saved delete IDs and deduplicates in order", () => {
    expect(parseSavedCommand(["delete", "10", "20", "10", "30"])).toEqual({
      action: "delete",
      messageIds: [10, 20, 30],
    })
  })

  test("rejects invalid saved delete arguments", () => {
    expect(() => parseSavedCommand(["delete"])).toThrow("Usage: buddytg saved delete")
    expect(() => parseSavedCommand(["delete", "0"])).toThrow("message-id requires a positive integer")
    expect(() => parseSavedCommand(["delete", "--all"])).toThrow("Unknown option: --all")
    const tooMany = Array.from({ length: 101 }, (_, i) => String(i + 1))
    expect(() => parseSavedCommand(["delete", ...tooMany])).toThrow("At most 100 message IDs")
  })

  test("parses saved label add, replace, remove, and clear", () => {
    expect(parseSavedCommand(["label", "42", "🔥"])).toEqual({
      action: "label",
      mode: "add",
      messageId: 42,
      tag: "🔥",
      title: undefined,
      replace: false,
    })
    expect(parseSavedCommand(["label", "42", "🔥", "--title", "Work", "--replace"])).toEqual({
      action: "label",
      mode: "add",
      messageId: 42,
      tag: "🔥",
      title: "Work",
      replace: true,
    })
    expect(parseSavedCommand(["label", "42", "--remove", "Work"])).toEqual({
      action: "label",
      mode: "remove",
      messageId: 42,
      tag: "Work",
    })
    expect(parseSavedCommand(["label", "42", "--clear"])).toEqual({
      action: "label",
      mode: "clear",
      messageId: 42,
    })
  })

  test("rejects conflicting or malformed saved label arguments", () => {
    expect(() => parseSavedCommand(["label", "42", "--clear", "🔥"])).toThrow("--clear cannot be combined")
    expect(() => parseSavedCommand(["label", "42", "--remove", "🔥", "--title", "Work"])).toThrow("--remove cannot be combined")
    expect(() => parseSavedCommand(["label", "42", "🔥", "--title", "1234567890123"])).toThrow("at most 12 characters")
    expect(() => parseSavedCommand(["label", "42", "-bad"])).toThrow("cannot start with '-'")
    expect(() => parseSavedCommand(["label", "42", "--remove", "--clear"])).toThrow("cannot start with '-'")
  })

  test("parses saved labels list, rename, and unname", () => {
    expect(parseSavedCommand(["labels"])).toEqual({ action: "labels", mode: "list" })
    expect(parseSavedCommand(["labels", "rename", "🔥", "Read", "later"])).toEqual({
      action: "labels",
      mode: "rename",
      tag: "🔥",
      title: "Read later",
    })
    expect(parseSavedCommand(["labels", "unname", "🔥"])).toEqual({
      action: "labels",
      mode: "unname",
      tag: "🔥",
    })
    expect(() => parseSavedCommand(["labels", "rename", "🔥", "TooLongLabelName"])).toThrow("at most 12 characters")
  })
})

describe("reaction resolution and tag merging", () => {
  test("strips variation selector-16 from standard emojis", () => {
    expect(normalizeEmojiReaction("❤️")).toBe("❤")
    expect(normalizeEmojiReaction("❤️‍🔥")).toBe("❤‍🔥")
    expect(resolveTagReaction("❤️", [])).toEqual(emoji("❤"))
  })

  test("resolves existing label titles case-insensitively and rejects ambiguous matches", () => {
    const tags = [savedTag(emoji("🔥"), "Work"), savedTag(custom("5436113877181941026"), "Ideas")]
    expect(resolveTagReaction("work", tags)).toEqual(emoji("🔥"))
    expect(resolveTagReaction("Ideas", tags)).toEqual(custom("5436113877181941026"))

    const duplicate = [savedTag(emoji("🔥"), "Work"), savedTag(emoji("👍"), "work")]
    expect(resolveTagReaction("Work", duplicate)).toEqual(emoji("🔥"))
    expect(() => resolveTagReaction("WORK", duplicate)).toThrow("Multiple Saved Messages labels")
  })

  test("parses custom:<document-id> and formats reactions", () => {
    const parsed = resolveTagReaction("custom:5436113877181941026", [])
    expect(formatTagReaction(parsed)).toBe("custom:5436113877181941026")
    expect(() => resolveTagReaction("custom:notanumber", [])).toThrow("positive integer ID")
  })

  test("merges and removes reactions without losing existing ones", () => {
    const merged = mergeTagReactions([emoji("🔥")], emoji("❤"))
    expect(merged.changed).toBe(true)
    expect(merged.reactions).toEqual([emoji("🔥"), emoji("❤")])

    const dup = mergeTagReactions(merged.reactions, emoji("❤️"))
    expect(dup.changed).toBe(false)

    const removed = removeTagReaction(merged.reactions, emoji("🔥"))
    expect(removed.removed).toBe(true)
    expect(removed.reactions).toEqual([emoji("❤")])
  })
})
