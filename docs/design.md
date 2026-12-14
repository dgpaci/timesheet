# Design

A personal clock: the user says which project they start on and when they move to another.
Start and end only — no type, no description. Development time that forge-desk records from
Claude sessions is shown alongside, never merged into the clock.

The model is erpy's `erpy_task.attivita`: one **activity** per project per day, made of
**sessions** (from–to); starting a project closes the open one (a switch); a closed activity can
be resumed.

## Data

Everything lives in the home folder, outside any repo.

| File | Content | Writers |
| --- | --- | --- |
| `~/.claude/timesheet/projects.json` | the personal project list | this plugin |
| `~/.claude/timesheet/clock.json` | the running clock, absent when stopped | this plugin |
| `~/.claude/timelog/<yyyy-mm-dd>.jsonl` | one interval per line (`docs/timelog.md`) | this plugin, forge-desk, p2kit |

**Projects** — `{ "projects": [ { "name": "anaci", "remotes": ["hub.genro.com/anaci/anaci"] },
{ "name": "admin", "remotes": [] } ] }`. A name is unique (case ignored); remotes are normalized
`host/owner/repo`. A project without remotes is non-repo work (administration, meetings, a
client).

**Clock** — `{ "start", "project", "remote" }`. One clock per person, shared by every session:
it is a file, not `$.store`, so every session's status line, the browser report and other
tools see the same clock.

**Time log line** written by this plugin, format unchanged:

```json
{"start": "2026-12-04T09:00:00+01:00", "end": "2026-12-04T10:30:00+01:00", "remote": "hub.genro.com/anaci/anaci", "ref": null, "kind": "desk", "source": "timesheet", "project": "anaci"}
```

- `remote` — the session's origin when it is one of the project's remotes, else the project's
  first remote, `null` for non-repo work. Readers keyed on the remote keep working.
- `project` — the project's **name** (p2kit's desk clock writes a folder path there). p2kit matches
  a line with no `remote` by folder, so non-repo time never lands in a p2kit project's timesheet.
- `kind: desk` — the user's own declared time, as p2kit's desk clock writes it, so p2kit's
  timesheets keep a kind they know. `ref: null` — no issue.
- Cut at local midnight; an interval under 60 s is dropped (a slip).

## Mapping the erpy model

- **activity** (project, day) = the `source: timesheet` lines of that project in the day file;
  forge-desk lines whose remote is one of the project's remotes are shown beside it as `dev`.
- **session** = one line.
- **switch** = stop and start at the same instant. **resume** = a new session on a project that
  already has an activity today. No extra storage: the time log is the activity.

## Overlaps

This plugin owns the rules (moved from p2kit, `docs/timelog.md`): the user's own time counts
once — where intervals overlap, declared time beats inferred (manual > clock > others >
presence), then an issue beats the project, then the latest started; forge-desk lines are never
cut by the clock, and a project's overlapping sessions count once (two chats on it, 10:00–10:20 and
10:10–10:30, make 30 minutes), while different projects each count in full. The pane shows only the
clock's lines, which never overlap one another (an edit that would is refused), and forge-desk's,
merged per project: it needs none of the ranking until it shows p2kit's lines too.

## Commands (phase 1)

| Command | Effect |
| --- | --- |
| `/ts` | status: running project and elapsed, today's own total per project |
| `/ts <project> [hh:mm]` | start, or switch from the running project; optional start time today |
| `/ts here [hh:mm]` | the same, on the project of this session's repo |
| `/ts stop [hh:mm]` | stop; a time corrects a clock left running |
| `/ts add <name> [<remote> \| here ...]` · `/ts rm <name>` · `/ts list` | manage the project list |
| `/ts web` | open the browser report (phase 3) |
| `/ts app` | open the desktop app |

`stop`, `here`, `add`, `rm`, `list`, `web`, `app`, `help` are reserved: no project may take those names. A time is
refused in the future or before the running session's start.

**Status line** — `⏱ anaci 0:42 · today 3:15`: the running session, and today's own time on that
project including it. Every session re-reads `clock.json` each 30 s, so a switch made in one
session shows in all of them. Stopped: no entry. A session running more than 10 hours gets a
`⚠` (a forgotten clock), never an automatic stop.

## The pane (phase 2)

A *Timesheet* tab, opened at session start beside the other mods' panes (and by a bare `/ts`):

- **Header** — the day (`◀` previous, `▶` next and *Today* on a past day), its own and dev totals,
  the clock button, `🌐` to open the browser report and `🖥` the desktop app. The clock button, today
  only: `▶` when stopped opens *Start on:* — every project, *Cancel*, and `+ <repo>` first when the
  session's repository is in no project — and a pick starts the clock through the same rules as
  `/ts <project>` (`hooks/clock.ts`); `+ <repo>` adds the project first, as `/ts add <repo> here`.
  `■` when running stops it as `/ts stop`.
- **One card per project** worked on that day, in the order work started: `●` running (green) or
  logged, `○` development time only; the time range, own time, `dev h:mm`; `▶` start (or switch) and
  `■` stop on today's cards; `▸` opens the sessions.
- **Sessions** — `from–to` and length; the running one reads `–now`. `✎` edits the times in place
  (*From*, *To*, Enter or *Save*), `✕` deletes after a *Delete this session?* confirmation,
  `+ session` adds time the clock missed. The running session is not edited: stop it first.
- **Start:** — today, the projects with no card yet, one `▶` each.
- A refused action shows its message in red (an edit's under its fields).

An edited or added session must last a minute, stay in its day (`24:00` ends it at midnight), end
by now, and overlap neither another clock session nor the running one. Mobile draws no inputs:
there the pane starts, stops and deletes, but does not edit.

**Edit path** — day files have concurrent appenders. An edit rewrites only `source: timesheet`
lines: the file is read, the other rows are copied verbatim, the result goes to
`<day>.jsonl.edit`, and a `sh` step moves it over the day file only while the file still has the
size it had when read; else the day is read again (three tries, then the edit is refused).

## The browser report (phase 3)

A read-only page, `~/.claude/timesheet/report.html`, opened by `/ts web` or the pane's `🌐`. The mod
writes it then and, once it exists, at each 30 s refresh; the page reloads itself every minute. Start, stop and edits
stay in the pane and `/ts`: the page has no server and never writes the time log.

- **Data** — every day file, only `source: timesheet` and `source: forge-desk` lines, read as the pane
  reads them (dev time to the project holding its remote, else the repository's name). Past days are
  kept in memory and read again only when their size or time changes; today is read at each write. A day
  file that cannot be read keeps its last reading.
  The page embeds the days' cards and the week and month rows as JSON (a `file://` page cannot read
  the day files itself).
- **Day** — the pane's cards, sessions shown, no buttons.
- **Week** — Monday to Sunday: a grid of projects × days (by own time, then dev time), own time with dev time beneath it in blue,
  totals per project and per day.
- **Month** — own, dev and days worked per project with a bar (same order as the week), then a calendar of daily totals.
- `◀`/`▶` move by day, week or month, *Today* goes back; the view and period stay in the URL hash
  (`#week/2026-11-30`; `#week` is the current one), so the minute's reload keeps them. Times are
  raw `h:mm`, never rounded.

## The desktop app

`artifact/index.html`, published as the Claude artifact *Timesheet*
(`89914df3-7fff-493c-b5be-bce8e2704a1e`, capability `desktop`, permissions `full-access` and
`menu-bar`). Installed from the Claude desktop app, it reads the same files with `desktop.fs` every
30 s and draws the report's three views; the menu bar item shows the running clock or today's own
time. It is a second reader of `docs/timelog.md`: it ports `parseDay`, `getCards` and the period
rows of `hooks/report.ts`, so a change to how the report reads the log changes both. The view is in
the hash as `#week-2026-11-30` (artifact hashes take no `/`). Never embeds data: a published
version holds only the page. Republish with `publish_files` from the file, slug above.

**Distribution.** `full-access` is granted only on an artifact of the viewer's own organization, so
every user publishes their own copy with the `ts-app` skill (`skills/ts-app/SKILL.md`), which
writes `~/.claude/timesheet/app.json` (`{ slug, url }`) and republishes to that slug on later runs.
`/ts app` and the pane's `🖥` (`hooks/app.ts`) open the installed bundle,
`~/Applications/Claude Apps/Timesheet.app` (named after the page's `<title>`), with `open`; not
installed, they refuse with the link from `app.json`, or point at the skill when there is none.

## Phases

1. **Slash command + status line** — done: the commands above, the status line, `docs/timelog.md` as
   the contract (adapted from p2kit's `pm-schema.md` → Time log, with the `timesheet` source).
2. **Pane in Claude** — done: the day's cards, start/switch/stop buttons, sessions edited, added
   and deleted, previous/next day.
3. **Local browser page** — done: the day's cards read-only, week and month totals per project.

Out of scope: p2kit reading this plugin's clock and lines (its own change), per-person recaps in
the project repos.

## Coexistence with p2kit's clock

Until p2kit becomes a reader, its desk clock (`p2kit-desk`) and this one can both run. p2kit
ranks an unknown source below its own clock, so overlapping time is not counted twice in its
timesheets; still, use one clock.
