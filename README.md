# timesheet

[![Documentation Status](https://readthedocs.org/projects/p2kit-timesheet/badge/?version=latest)](https://p2kit-timesheet.readthedocs.io/en/latest/)

A Claude Code mod for a personal timesheet. Say which project you start on and when you move to
another: the clock writes start and end to the local time log `~/.claude/timelog/`, shared with
[forge-desk](https://github.com/dgpaci/forge-desk) (which records your Claude development sessions
there) and [p2kit](https://github.com/dgpaci/p2kit) (which reads it for project timesheets). The
running project and its time show in the status line of every session.

New here? Read the [guide](docs/guide.md): your projects, a worked day, the pane and the browser
report, with screenshots.

## Use

```
/ts add webshop here        # a project, with this repository's origin
/ts add admin               # non-repo work
/ts webshop                 # start, or switch from the running project
/ts admin 14:30             # switch at a past time today
/ts here                    # the project of this session's repository
/ts stop [hh:mm]            # stop
/ts                         # today: own time per project, and Claude development time
/ts list · /ts rm <name>
/ts web                     # the report in the browser: day, week, month
/ts app                     # the desktop app (publish your copy with /timesheet:ts-app)
```

A time is today's `hh:mm`, refused in the future, before the running session's start, or inside
time already logged. `stop`, `here`, `add`, `rm`, `list`, `web`, `app` and `help` cannot be project names.

**Status line** — `⏱ webshop 0:42 · today 3:15`: the running session, and today's own time on
that project. Every session reads the clock again every 30 s; after 10 hours the session gets a
`⚠` (a forgotten clock), never an automatic stop.

**Pane** — *Timesheet*, beside the other mods' panes, shows a day as one card per project: time
range, own time and Claude development time, `▶`/`■` to start, switch and stop, and the sessions
of a card to edit (`✎`), add (`+ session`) or delete (`✕`). `◀`/`▶` move between days. The header's
own `▶` starts the clock on any project, and turns into `■` while the clock runs: the same as
`/ts <project>` and `/ts stop`. A session's repository in no project is offered as `+ <repo>`,
which adds it as a project and starts it.

**Browser report** — `/ts web`, or the pane's `🌐`, opens `~/.claude/timesheet/report.html`: the
day's cards, a week grid of projects × days and a month summary with a calendar, own time and
Claude development time apart. It reloads every minute; edits stay in the pane.

**Desktop app** — the same three views as a Claude artifact installed as an app from the Claude
desktop app. It reads the time log itself every 30 s, so it stays current with no Claude Code
session open, and puts the running project and today's total in the macOS menu bar. File access is
granted only on an artifact of your own organization, so each user publishes their own copy:
`/timesheet:ts-app` publishes it (or updates it) and records its link; open the link in the Claude
desktop app and choose **Install as app**. Then `/ts app`, or the pane's `🖥`, opens it. Source:
`artifact/index.html`.

**Own time and development time** are never added together: own time is the clock, one project at
a time; development time is forge-desk's lines, shown on the project holding their repository:
overlapping Claude sessions on one project count once, sessions on different projects each in full.

## Data

| File | Content |
|---|---|
| `~/.claude/timesheet/projects.json` | the project list: names and their remotes |
| `~/.claude/timesheet/clock.json` | the running clock, absent when stopped |
| `~/.claude/timesheet/report.html` | the browser report |
| `~/.claude/timesheet/app.json` | your copy of the desktop app, `{ slug, url }` |
| `~/.claude/timelog/<yyyy-mm-dd>.jsonl` | the shared time log: one interval per line |

The time log is a contract between tools, owned here: [docs/timelog.md](docs/timelog.md). This
mod appends `source: timesheet` lines and, from the pane, rewrites only those.

## Docs

- [docs/guide.md](docs/guide.md) — the user guide.
- [docs/timelog.md](docs/timelog.md) — the time log contract and its overlap rules.
- [docs/design.md](docs/design.md) — design and phases (1: command and status line; 2: pane with
  the day's cards; 3: browser report).

Published with MkDocs on Read the Docs (`mkdocs.yml`, `.readthedocs.yaml`). To preview locally:

```bash
pip install -r docs/requirements.txt && mkdocs serve
```

The screenshots in `docs/images/` come from fictional data: `docs/demo/render-demo.mts` writes the
report page, to be captured at `#day`, `#week` and `#month`.

```bash
npx tsx docs/demo/render-demo.mts /tmp/report-demo.html
```

## Development

The repository root is the plugin, with no Node dependencies: file I/O goes through the mod
runtime. Clock and project list: `hooks/clock.ts`; the `/ts` command: `hooks/command.ts`; time log
files: `hooks/timelog.ts`; status line and totals: `hooks/summary.ts`; pane: `hooks/pane.tsx`,
with the edit path in `hooks/edit.ts`; browser report: `hooks/report.ts`; desktop app:
`artifact/index.html`, a port of the report that reads the files itself (keep the two in step).

Load it for one session, or in every session by adding the path to `CLAUDE_CODE_PLUGIN_DIRS` in the
`env` block of `~/.claude/settings.json`:

```bash
claude --plugin-dir ~/sviluppo/claude/timesheet
```

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

## License

MIT
