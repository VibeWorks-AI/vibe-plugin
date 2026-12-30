# VibeWorks for Claude Code

One plugin that adds the VibeWorks connector to Claude Code, reports each session's counts, token totals and timings to your VibeWorks profile, and gives you its commands.

## What it sends

After every reply, and once more when a session ends, the plugin reads the session's transcript file on your machine and sends VibeWorks only:

- when the session started and the last time it was active, and the minutes you were actually working
- how many prompts you typed and how many were slash commands
- how many tool calls Claude made, by kind: reading, editing, shell, web pages, web searches, skill, subagent, connector, to-do lists, plan mode, scheduled jobs, worktrees, questions
- which connectors were used, by name, and how many times each was called, plus the kind each one is (code, chat, documents, and so on)
- how many skills and subagents ran, and how often the context was compacted
- how many commands ran in the background, how many pictures you pasted, how many plans Claude finished writing, and how many different branches the session touched (a count, never a branch name)
- the highest effort level Claude used (low, medium, high, xhigh or max)
- an estimate of the seconds Claude worked alone and the seconds you were hands on, from message times
- the model, the Claude Code version, the permission mode
- the repository as owner/name when the folder is a GitHub repository, and a hash of the folder path
- counts about your setup, read from files on your machine: instruction files (CLAUDE.md) and their total words, permission rules, MCP servers, hook events, subagent files you wrote, projects with memory, how many Claude Code projects you have, and how many of them have an instruction file. Numbers only. No rule text, no server or hook names, no file contents, no folder names
- how many tokens each session used on each day, subagents included. Tokens Claude reads back from its cache are left out. The first time, it also counts the sessions from the last 30 days still on your machine

To count tokens it reads the session files on your machine, in the background, and keeps its own running list in `~/.claude/vibeworks/tokens` so no message is counted twice. That list holds scrambled message ids, session ids, days, numbers, and where each session file sits. For each session and day, the plugin sends VibeWorks the session id, the day and the total. If people can see the "How I use AI" part of your profile, they can see your token total, unless you hide that app or your VibeScore.

It never sends prompts, replies, code, file names, or anything you or Claude wrote.

## Reads, if you turn them on

When VibeWorks offers reads as you connect and you say yes, the plugin also reads each session for the behaviors behind your score. When a session with three or more prompts ends, it runs one read through your own Claude Code in non-interactive mode: the transcript goes to Anthropic under your account, and VibeWorks receives which of the public codebook's behaviors you showed, each with a note under 25 words, plus one short note about the session that Claude writes. Never a quote, a name, code, or a file name. After your next reply, it reads the last month of sessions on your machine in the background, once. Claude Code keeps session files for about 30 days (`cleanupPeriodDays` in `~/.claude/settings.json`); raise it to keep older sessions readable. Each read costs tokens of your plan. A session read once is never read again.

Nothing is sent until you connect. Delete `~/.claude/vibeworks/token.json` to stop.

## Upload a project, in one ask

Say "Hey VibeWorks, upload this" or run `/vibeworks:upload` in the project's folder. Claude Code reads the project and writes its page, starts the app on your machine with made up sample data, films three to six short shots of it in use, shows you the words and the pictures, and asks once. On yes it sends the page, the build story, and the shots. VibeWorks cuts the clips to length and puts them on the page.

When the app keeps its data online, Claude Code makes a small stand-in on your machine with made up entries and films against that. Before it starts the app, it lists every setting that holds an online address or a key. Each one that holds the app's data or sign in, can send a message or charge a card, spends your money, such as a paid AI key, or is unclear gets a made up or local value. If one of those can't be swapped, it does not film.

While filming, the page may load fonts, styles, scripts and pictures from the web. Common visit counters and error trackers, such as Google Analytics and Sentry, are blocked and filming goes on. If the page tries to send or fetch data anywhere else off your machine, filming stops and every picture and clip is deleted. A public service such as weather can be let through, and Claude Code shows you which ones before it sends anything. The film program sees only what the page calls. It can't see calls the app's own server makes, so the settings check covers those. It also can't catch data tucked inside the address of a script or a picture, unless that address is on the list Claude Code told it to keep away from.

No password is asked for. Filming never opens your live site, and VibeWorks takes no pictures of it. If your page has a live link, VibeWorks reads the words on that public page to help write yours. What leaves the machine, all shown to you first: the page's words, the build story (your opening brief in your own words and short notes on the moments you stepped in), pictures and short recordings of the sample data, and the repository's counts and dates. Never code or file contents.

The first time, filming installs a small browser driver and uses the Chrome already on your machine. Claude Code may ask you to approve a few commands as it starts and fills the local copy.

## Screenshots, when you ask

Say "send screenshots to VibeWorks" or run `/vibeworks:screens`. Claude Code fills a local copy of the app with made up sample data, photographs it with whatever browser tool it has, writes a title and a line for each picture, shows you the list, and sends only those pictures and words to your project page. They land on a draft page at once and wait as suggestions on a published page. Nothing else from your machine goes with them.

## Install

From a marketplace that lists it:

```
claude plugin marketplace add VibeWorks-AI/vibe-plugin
claude plugin install vibeworks@vibeworks
```

Or straight from this folder while developing:

```
claude --plugin-dir ./plugin/vibeworks
```

Then, inside Claude Code:

1. `/mcp`, pick VibeWorks, and sign in.
2. `/vibeworks:connect` and say yes when it shows you the file it will write.
3. `/vibeworks:menu` any time to see what else you can do.
4. `/vibeworks:upload` in a project folder to put it on VibeWorks, clips and all.
5. `/vibeworks:screens` to send only screenshots of the app to your project page.

## Test the reporter

```
node --test "plugin/vibeworks/scripts/*.test.js"
```
