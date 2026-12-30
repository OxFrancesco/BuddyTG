import { VERSION } from "./version"

/**
 * The one description of every command. `buddytg` prints the overview, and
 * `buddytg help <command>` or `buddytg <command> --help` prints one entry.
 * site/check.ts reads it too, so the website cannot name a command that isn't here.
 */
export interface CommandHelp {
  readonly name: string
  readonly args?: string
  readonly summary: string
  readonly options?: ReadonlyArray<readonly [flag: string, text: string]>
  readonly notes?: ReadonlyArray<string>
  readonly examples: ReadonlyArray<string>
}

export interface CommandGroup {
  readonly title: string
  readonly commands: ReadonlyArray<CommandHelp>
}

const PEER = "<peer> is \"me\" (Saved Messages), @username, a phone number, an ID from `buddytg chats`, or a t.me link."

export const GROUPS: ReadonlyArray<CommandGroup> = [
  {
    title: "Set up",
    commands: [
      {
        name: "login",
        summary: "Log in to Telegram with a QR code",
        options: [["--phone", "Use your phone number and a code instead"]],
        notes: [
          "The first login asks for an api_id and api_hash. Get them free at https://my.telegram.org/apps",
          "Both stay in the local secret store. TG_API_ID and TG_API_HASH in the environment override them.",
          "Linux connects over WebSocket. Set BUDDYTG_TRANSPORT=tcp to use TCP.",
        ],
        examples: ["buddytg login", "buddytg login --phone"],
      },
      {
        name: "status",
        summary: "Show what is set up and what to run next",
        options: [["--json", "Print one JSON object"]],
        notes: ["Reads only this computer. `buddytg whoami` checks the session with Telegram."],
        examples: ["buddytg status"],
      },
      {
        name: "bot login",
        summary: "Set up your own bot for notify, ask and approvals",
        notes: ["Create the bot with @BotFather, send it /start, then paste its token when asked."],
        examples: ["buddytg bot login"],
      },
      { name: "whoami", summary: "Show the logged-in account", examples: ["buddytg whoami"] },
      { name: "logout", summary: "End the session and delete every stored secret", examples: ["buddytg logout"] },
    ],
  },
  {
    title: "Messages",
    commands: [
      { name: "send", args: "<peer> <message>", summary: "Send a message", notes: [PEER], examples: ['buddytg send me "Saved for later"', 'buddytg send @username "Hello"'] },
      { name: "reply", args: "<peer> <message-id> <message>", summary: "Reply to one message", notes: [PEER, "Sends nothing if that message no longer exists."], examples: ['buddytg reply @username 4120 "On it"'] },
      { name: "edit", args: "<peer> <message-id> <message>", summary: "Replace the text of a message you sent", notes: [PEER], examples: ['buddytg edit @username 4121 "On it, done by Friday"'] },
      { name: "pin", args: "<peer> <message-id>", summary: "Pin a message without notifying the chat", options: [["--unpin", "Unpin it instead"]], notes: [PEER], examples: ["buddytg pin me 4120", "buddytg pin me 4120 --unpin"] },
      {
        name: "history",
        args: "<peer>",
        summary: "Print recent messages, oldest first",
        options: [["--limit <n>", "Messages to read (default 20, max 100)"], ["--before <message-id>", "Only messages older than this one"]],
        notes: [PEER, "Prints JSON lines. Reading never marks messages as read."],
        examples: ["buddytg history @username --limit 50"],
      },
      {
        name: "search",
        args: "<query>",
        summary: "Search messages in every chat",
        options: [["--chat <peer>", "Search one chat only"], ["--limit <n>", "Results to return (default 20, max 50)"]],
        notes: ["Prints JSON lines."],
        examples: ['buddytg search "invoice"', 'buddytg search "invoice" --chat @username'],
      },
      {
        name: "unread",
        summary: "List chats with unread messages",
        options: [["--limit <n>", "Chats to list (default 20, max 100)"], ["--skip-archived", "Leave out archived chats"]],
        notes: ["Checks your 500 most recent chats. Prints JSON lines."],
        examples: ["buddytg unread"],
      },
      {
        name: "chats",
        args: "[query]",
        summary: "List chats, groups and channels with their IDs",
        options: [["--limit <n>", "Chats to list (default 50)"], ["--archived", "Include archived chats"]],
        examples: ["buddytg chats", "buddytg chats design --archived"],
      },
    ],
  },
  {
    title: "Files and exports",
    commands: [
      {
        name: "file send",
        args: "<peer> <path>",
        summary: "Send one file, after you confirm the recipient",
        options: [
          ["--caption <text>", "Add a caption"],
          ["--as <document|photo>", "Keep the exact bytes (default), or send as a photo"],
          ["--reply-to <message-id>", "Reply to a message, or post in a topic (a topic's ID is its first message)"],
          ["--confirm-to <id>", "Confirm without a prompt; must match the recipient's ID"],
          ["--confirm-telegram", "Approve in Telegram, through your bot"],
        ],
        notes: [PEER],
        examples: ["buddytg file send me archive.zip", 'buddytg file send @username photo.jpg --as photo --caption "From the trip"'],
      },
      {
        name: "file download",
        args: "<peer> <message-id> | <t.me link>",
        summary: "Download one attachment without overwriting existing files",
        options: [
          ["--to <directory>", "Where to save it (required)"],
          ["--name <filename>", "Choose the file name"],
          ["--max-size <size>", "Maximum download size (default 2GiB, max 4000MiB)"],
          ["--confirm-from <id>", "Confirm without a prompt; must match the source's ID"],
        ],
        examples: ["buddytg file download me 123 --to ~/Downloads", "buddytg file download https://t.me/publicgroup/456 --to ~/Downloads"],
      },
      {
        name: "export",
        args: "<directory>",
        summary: "Export full chat history to JSON lines files",
        options: [["--limit <n>", "Only the n most recently active chats"], ["--channels", "Include broadcast channels"]],
        notes: ["Uses Telegram's own data export. Run it again to continue after an interruption."],
        examples: ["buddytg export ~/telegram-export"],
      },
      {
        name: "bookmarks",
        args: "[file]",
        summary: "Export Saved Messages to Markdown",
        options: [["--download-media", "Also save the attachments beside the export"]],
        notes: ["Writes saved-messages.md unless you name a file."],
        examples: ["buddytg bookmarks notes/telegram.md --download-media"],
      },
    ],
  },
  {
    title: "Saved Messages",
    commands: [
      { name: "saved delete", args: "<message-id> [message-id...]", summary: "Delete Saved Messages after saving a local copy", examples: ["buddytg saved delete 4120 4121"] },
      { name: "saved archive", summary: "Copy new or changed Saved Messages to this computer", options: [["--domain <domain>", "Only messages that link to this domain"]], examples: ["buddytg saved archive --domain x.com"] },
      {
        name: "saved archived",
        summary: "List the local copies, newest first",
        options: [["--domain <domain>", "Only messages that link to this domain"], ["--deleted", "Only messages deleted from Telegram"], ["--limit <n>", "Messages to list (default 50, max 1000)"]],
        examples: ["buddytg saved archived --deleted"],
      },
      {
        name: "saved label",
        args: "<message-id> [tag]",
        summary: "Add, replace or remove a label",
        options: [
          ["--title <name>", "Name the label (max 12 characters)"],
          ["--replace", "Replace the message's labels"],
          ["--remove <tag>", "Remove one label"],
          ["--clear", "Remove every label"],
        ],
        notes: ["A tag is an emoji, custom:<id>, or an existing label's name. Labels need Telegram Premium."],
        examples: ["buddytg saved label 4120 🔥 --title Work", "buddytg saved label 4120 --clear"],
      },
      {
        name: "saved labels",
        args: "[rename <tag> <title> | unname <tag>]",
        summary: "List labels, or change a label's name",
        examples: ["buddytg saved labels", "buddytg saved labels rename 🔥 Urgent"],
      },
    ],
  },
  {
    title: "Your bot",
    commands: [
      {
        name: "notify",
        args: "<message>",
        summary: "Send yourself a push notification",
        options: [["--html", "Read the message as HTML"], ["--markdown", "Read the message as MarkdownV2"], ["--silent", "Deliver without sound"]],
        examples: ['buddytg notify "Build finished"', 'buddytg notify --html "<b>Build passed</b>"'],
      },
      {
        name: "ask",
        args: "<question>",
        summary: "Ask in Telegram, wait, and print the answer",
        options: [["--option <value>=<label>", "Add a button (up to 8)"], ["--timeout <seconds>", "How long to wait (default 540, max 86400)"], ["--silent", "Deliver without sound"]],
        examples: ['buddytg ask --option "yes=Ship it" --option "no=Not yet" "Deploy now?"'],
      },
      {
        name: "approvals",
        args: "[on|off]",
        summary: "Make messages to other people wait for your tap",
        notes: [
          "Your bot shows the recipient and the exact text, and waits up to 9 minutes for you to tap Send. Saved Messages and your own bot's chat go through at once.",
          "Without on or off, it prints whether approvals are on or off. Turning approvals off needs a tap too.",
        ],
        examples: ["buddytg approvals on", "buddytg approvals"],
      },
      {
        name: "approve",
        summary: "Show the text on stdin in Telegram and wait for Send",
        options: [["--timeout <seconds>", "How long to wait (default 540, 5 to 3600)"]],
        notes: ["Exits 0 only after you tap Send. Exits 3 when you decline or do not answer."],
        examples: ["buddytg approve < message.txt"],
      },
      {
        name: "hook add",
        args: "<claude|codex>",
        summary: "Answer a coding agent's permission requests in Telegram",
        options: [["--print", "Show what it would do without changing anything"]],
        notes: ["Adds a PermissionRequest hook for every project. Without an answer, the agent asks you on this computer."],
        examples: ["buddytg hook add claude", "buddytg hook add codex --print"],
      },
      {
        name: "hook permission",
        summary: "Handle one permission request (the hook runs this)",
        notes: ["Reads the request on stdin and prints the decision."],
        examples: ["buddytg hook permission < request.json"],
      },
    ],
  },
  {
    title: "MCP server",
    commands: [
      {
        name: "mcp add",
        args: "<claude|codex|cursor|vscode>",
        summary: "Add BuddyTG to a coding agent",
        options: [["--print", "Show what it would do without changing anything"]],
        examples: ["buddytg mcp add claude", "buddytg mcp add cursor --print"],
      },
      { name: "mcp config", summary: "Print the JSON for any other MCP client", examples: ["buddytg mcp config"] },
      { name: "mcp", summary: "Run the server on stdio (your MCP client does this)", examples: ["buddytg mcp"] },
      {
        name: "mcp http",
        summary: "Run the server over HTTP with Log in with Telegram",
        options: [
          ["--url <origin>", "Public address behind a tunnel, such as https://buddytg.example.com"],
          ["--port <n>", "Port to listen on (default 8790)"],
          ["--host <addr>", "Address to listen on (default 127.0.0.1)"],
          ["--allow-read", "Let clients read history, search, unread chats and the local archive (off by default)"],
          ["--allow-plaintext", "Allow another --host without TLS; tokens then cross the network unencrypted"],
        ],
        examples: ["buddytg mcp http --url https://buddytg.example.com"],
      },
      { name: "mcp setup", summary: "Store the Login Widget credentials for `mcp http`", examples: ["buddytg mcp setup"] },
      { name: "mcp revoke", summary: "Sign out every client of `mcp http`", examples: ["buddytg mcp revoke"] },
    ],
  },
]

export const COMMANDS = GROUPS.flatMap((group) => group.commands)

const signature = (command: CommandHelp) => (command.args ? `${command.name} ${command.args}` : command.name)

/** Two aligned columns; a left side too long for its column keeps its text on the next line. */
const columns = (rows: ReadonlyArray<readonly [string, string]>, width: number) =>
  rows.map(([left, right]) => (left.length > width ? `  ${left}\n  ${" ".repeat(width)}  ${right}` : `  ${left.padEnd(width)}  ${right}`)).join("\n")

export const overview = () =>
  [
    `BuddyTG ${VERSION}`,
    "Telegram from your terminal and your coding agents.",
    "",
    ...GROUPS.flatMap((group) => [group.title, columns(group.commands.map((command) => [command.name, command.summary]), 16), ""]),
    "Run `buddytg help <command>` for its options and examples.",
  ].join("\n")

export const commandHelp = (command: CommandHelp) =>
  [
    command.summary,
    "",
    "Usage",
    `  buddytg ${signature(command)}${command.options ? " [options]" : ""}`,
    ...(command.options ? ["", "Options", columns(command.options, 26)] : []),
    ...(command.notes ? ["", ...command.notes] : []),
    "",
    command.examples.length === 1 ? "Example" : "Examples",
    ...command.examples.map((example) => `  ${example}`),
  ].join("\n")

/** The longest command the words start with, so `mcp add claude` finds `mcp add`. */
export const findCommand = (words: ReadonlyArray<string>) =>
  COMMANDS.find((command) => command.name === words.slice(0, 2).join(" ")) ?? COMMANDS.find((command) => command.name === words[0])

/** One command in full, or the list when a word such as `file` starts several. */
export const helpFor = (words: ReadonlyArray<string>): string | undefined => {
  const command = findCommand(words)
  const family = COMMANDS.filter((candidate) => candidate.name === words[0] || candidate.name.startsWith(`${words[0]} `))
  if (command && (command.name !== words[0] || family.length === 1)) return commandHelp(command)
  if (family.length === 0) return undefined
  return [
    columns(family.map((member) => [signature(member), member.summary]), 34),
    "",
    `Run \`buddytg help ${family.at(-1)!.name}\`, or any of the others, for options and examples.`,
  ].join("\n")
}

/** Edits between two words, where swapping two neighbouring letters counts once. */
const distance = (a: string, b: string) => {
  let before: number[] = []
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2]! + 1 : Infinity
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), swapped))
    }
    before = row
    row = next
  }
  return row[b.length]!
}

/** `sned` suggests `send`; a word unlike every command suggests nothing. */
export const suggest = (word: string) => {
  const names = [...new Set(COMMANDS.map((command) => command.name.split(" ")[0]!))]
  const [best] = names.map((name) => ({ name, cost: distance(word.toLowerCase(), name) })).sort((a, b) => a.cost - b.cost)
  return best && best.cost <= Math.max(1, Math.floor(word.length / 3)) ? best.name : undefined
}
