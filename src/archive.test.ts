import { describe, expect, test } from "bun:test"
import { linkMatchesDomain, normalizeDomain, parseArchive } from "./archive"
import { parseSavedCommand } from "./saved"

describe("archive domain matching", () => {
  test("matches the domain and its subdomains, never lookalikes", () => {
    const domain = normalizeDomain("https://www.X.com/")
    expect(domain).toBe("x.com")
    expect(linkMatchesDomain("https://x.com/a/status/1", domain)).toBe(true)
    expect(linkMatchesDomain("https://mobile.x.com/a", domain)).toBe(true)
    expect(linkMatchesDomain("x.com/a", domain)).toBe(true)
    expect(linkMatchesDomain("https://notx.com/a", domain)).toBe(false)
    expect(linkMatchesDomain("https://x.com.evil.io/a", domain)).toBe(false)
    expect(() => normalizeDomain("--deleted")).toThrow("Invalid domain")
  })

  test("the last snapshot of a message wins and broken lines are skipped", () => {
    const records = parseArchive(
      [
        JSON.stringify({ id: 1, date: "2026-01-01T00:00:00.000Z", text: "old", links: [], archivedAt: "a" }),
        "{not json",
        JSON.stringify({ id: 1, date: "2026-01-01T00:00:00.000Z", text: "new", links: [], archivedAt: "b", deletedAt: "b" }),
      ].join("\n"),
    )
    expect(records.size).toBe(1)
    expect(records.get(1)).toMatchObject({ text: "new", deletedAt: "b" })
  })

  test("parses archive and archived arguments", () => {
    expect(parseSavedCommand(["archive", "--domain", "x.com"])).toEqual({ action: "archive", domain: "x.com" })
    expect(parseSavedCommand(["archived", "--deleted", "--limit", "5"])).toEqual({
      action: "archived",
      domain: undefined,
      deletedOnly: true,
      limit: 5,
    })
    expect(() => parseSavedCommand(["archive", "--domain"])).toThrow("--domain requires")
  })
})
