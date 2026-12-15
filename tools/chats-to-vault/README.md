# chats-to-vault

Turns your AI chats (Claude Code, ChatGPT, claude.ai, Gemini) into short summary notes in an Obsidian vault, so the vault can be your second brain. It writes one note per chat, plus an index and one hub note per Claude Code project.

```
<your vault>/Chats/
  Claude Code/<project>/2026-12-14 Fix the cart bug.md
  Claude Code/<project>/<project> chats.md     (hub: every chat of that project)
  ChatGPT/2026-03-02 Trip plan.md
  Claude/...
  Gemini/...
  Chats Index.md                               (every chat, newest first)
  .state.json                                  (what is already done)
```

Each note has front matter (`source`, `chat_id`, `date`, `project`, `tags`), a short summary, key points, decisions and open questions or next steps. Tags and `[[links]]` connect the notes in Obsidian's graph.

## What it sends where

Summaries are written by a model from the Anthropic API (default `claude-haiku-5-5`, the cheapest). **The text of your chats is sent to Anthropic.** Before that, the tool hides common secrets (API keys, tokens, passwords, `.env` style lines, private keys, web addresses with a password). This is best effort: it catches known shapes, not everything. Tool output, thinking and attachments are never sent, only what you and the assistant wrote. Use `--source` or a separate vault if some chats must not leave your machine.

Nothing else leaves your machine. Notes are written only into the vault you name.

## Before the first run

```bash
npm install
npm run build
```

Give it an Anthropic key. Either sign in once (`ant auth login`) or set `ANTHROPIC_API_KEY` in your shell. The timer in [the daily timer section](#daily-timer) reads the key from the Mac Keychain instead.

## First run

1. **Dry run.** Shows counts and a rough cost. Sends nothing, writes nothing.

   ```bash
   node tools/chats-to-vault/run.mjs --vault "<your vault>" --claude-code ~/.claude/projects --dry-run
   ```

2. **A small batch**, newest chats first, then open the vault in Obsidian and look at the notes:

   ```bash
   node tools/chats-to-vault/run.mjs --vault "<your vault>" --claude-code ~/.claude/projects --limit 5
   ```

3. **Everything**, with a spending cap:

   ```bash
   node tools/chats-to-vault/run.mjs --vault "<your vault>" --claude-code ~/.claude/projects --max-cost 2
   ```

It is safe to stop with Ctrl+C and run again. Progress is saved after every chat. A chat whose summary fails gets no note (nothing is invented) and is tried again next time.

## Getting the exports

Claude Code chats are already on your disk (`~/.claude/projects`). The others have to be exported by you. ChatGPT and claude.ai have no schedule and no way to pull your history from code, so this is a manual step about once a month.

- **ChatGPT**: Settings, Data controls, Export data. A download link arrives by email. Keep the zip.
- **claude.ai**: Settings, Privacy, Export data. Same: email link, keep the zip.
- **Gemini**: [Google Takeout](https://takeout.google.com): deselect everything, select only Gemini Apps (under My Activity), choose JSON if offered. Takeout can repeat the export every 2 months for a year and deliver it to Google Drive. Not available with Advanced Protection. Deleted chats are not included.

Put the zips in folders outside the repo, one per source, for example `~/chat-exports/chatgpt`, `~/chat-exports/claude`, `~/chat-exports/gemini`. No need to unzip: the tool opens them into a temporary folder and deletes it afterwards. Then point the tool at them:

```bash
node tools/chats-to-vault/run.mjs --vault "<your vault>" \
  --chatgpt ~/chat-exports/chatgpt --claude ~/chat-exports/claude --gemini ~/chat-exports/gemini
```

Every export holds all your chats, so the first one brings in your whole past. After that a new export only pays for the chats that are new. If the same chat is in several exports, the newest copy wins.

## Daily timer

A macOS `launchd` timer runs the tool every day. Claude Code chats are picked up automatically. Web chats arrive whenever you drop a new export into the folders above. There is no live sync: the tool runs once a day, skips chats still in use (changed in the last 30 minutes), and a chat that grew is summarized again only after 10 or more new messages.

1. Put your key in the Keychain. Terminal asks for it, so it never lands in your shell history or a file:

   ```bash
   security add-generic-password -a "$USER" -s wisdum-chats-anthropic -w
   ```

2. Install the timer (run it yourself: it adds a file to `~/Library/LaunchAgents`):

   ```bash
   tools/chats-to-vault/schedule/install.sh --vault "<your vault>" --exports ~/chat-exports --max-cost 2
   ```

   `--max-cost` is the most one run may spend. `--hour` sets the hour (default 21). If the Mac is asleep then, the run happens when it wakes; if it is off all day, that day is skipped.

3. Test it once now, then read the log. A second run straight after should say `0 new chats`:

   ```bash
   launchctl kickstart gui/$(id -u)/com.wisdum.chats-to-vault
   tail -f ~/Library/Logs/chats-to-vault.log
   ```

To stop it: `tools/chats-to-vault/schedule/uninstall.sh`. It leaves your vault, notes, Keychain item and log alone.

Things to know:

- **macOS privacy.** A timer started by `launchd` may be refused access to `~/Downloads`, `~/Documents`, iCloud Drive and some Google Drive folders. Keep the export folders somewhere else (like `~/chat-exports`), or give `node` Full Disk Access in System Settings, Privacy and Security.
- **Node path.** The installer saves the path of the `node` it finds. If you move Node (for example with a version manager), run `install.sh` again.
- The log grows slowly and is never trimmed. It holds chat titles, not chat text.
- A failure or a reached spending cap shows a Mac notification.

## Options

Run `node tools/chats-to-vault/run.mjs --help` for the full list. The ones you will use most:

| Option | What it does |
| --- | --- |
| `--dry-run` | Counts and a rough cost. Sends and writes nothing. |
| `--limit N` | At most N chats this run, newest first. |
| `--since 2026-11-01` | Ignore chats last changed before that day. |
| `--source claude-code` | Only one source. Can be repeated. |
| `--max-cost 2` | Stop starting new summaries after about $2. The rest waits for the next run. |
| `--model claude-sonnet-5-5` | Better summaries, about 20 times the price of the default. |

## Good to know

- **The tool owns the notes under `Chats/`.** When a chat is summarized again, its note is replaced, and the index and hub notes are rewritten on every run. Put your own thoughts in separate notes and link to the chat note.
- **Starting over:** delete the `Chats` folder in the vault (it holds the state file). If you delete only `.state.json`, existing notes are kept and the same chats get a second note with an id in its name.
- **Cost:** shown by `--dry-run` before you spend anything. The cap counts the tokens the model reported, so a failed attempt that returned text is counted; a request that failed before the model answered is not. Prices are Anthropic's list prices from 2026-11-03.
- **Claude Code:** only the text you and the assistant wrote is kept. Sessions with fewer than 4 messages, side-agent work, and messages the app wrote for you (task notifications, command output) are skipped. The project name is the folder you were working in, not a worktree.
- **ChatGPT:** follows the branch you actually saw (the last answer after edits or regenerations). Images and files are skipped.
- **Gemini is not checked against a real export yet.** The reader follows Google's documented activity format: one entry per prompt, which it groups into one chat when prompts are less than 30 minutes apart. The HTML version (`MyActivity.html`) is not read yet and is reported. If your export looks different, the summary line will show 0 chats: send a small sample.
- **Summaries are in English** whatever language the chat was in.

## How it is built

The readers (`platform/inputs/src/chat-transcripts/`), the summarizer with its secret hiding (`platform/ai/src/summaries/`) and the vault writer are normal tested package code. This folder is only the command line and the timer. `ai-export-connector.ts`, which feeds Claude and ChatGPT exports to Wisdum itself, uses the same readers.
