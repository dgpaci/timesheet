# timesheet guide

timesheet is a clock for **one person**. It answers one question — *what was I working on, and
for how long?* — with as little ceremony as possible: you name the project when you start and
when you move to another. There is no task, no description, no timer to remember to pause between
two projects: starting one closes the other.

Beside your own time, timesheet shows the time your Claude sessions were active in each project's
repositories, as forge-desk records it. The two are never added together: one is the time you
declared, the other is what your Claude sessions did, often in parallel.

The screenshots below are the browser report with demo data: a developer working on two
repositories, `acme/webshop` and `acme/billing`, plus administration and meetings.

## Your projects

A project is a name, and optionally the repositories that belong to it. Add them once:

```
/ts add webshop here                          # this session's repository
/ts add billing github.com/acme/billing       # a repository by its remote
/ts add admin                                 # work outside any repository
/ts add meetings
/ts list
```

- A name is letters, digits, `-`, `_` or `.`, and is unique whatever its case. The words of the
  command — `stop`, `here`, `add`, `rm`, `list`, `web`, `app`, `help` — cannot be project names.
- A repository is written as its remote, in any form git accepts
  (`git@hub.genro.com:anaci/anaci.git`, an `https://` URL, `host/owner/repo`); `here` takes the
  origin of the session's checkout. A project may have several repositories, and a repository
  belongs to one project only.
- `/ts rm <name>` takes a project off the list; the time already logged on it stays. The project
  the clock runs on cannot be removed: stop it first.

The list is yours, in `~/.claude/timesheet/projects.json`, the same in every session.

## A worked day

**08:50 — administration.** `/ts admin` starts the clock: *Started admin at 08:50.* From now on
the status line of every Claude session shows `⏱ admin 0:00 · today 0:00`, and counts up.

**09:15 — billing.** In a session opened in the billing checkout, `/ts here` starts the project of
that repository and closes admin at the same instant: *Stopped admin (0:25). Started billing at
09:15.* `/ts billing` from any other session does the same.

**Morning — Claude at work.** Two Claude sessions on billing issues run while you review and
answer them. forge-desk logs their active stretches; timesheet shows them as `dev` time on
billing, without touching your own.

**12:55 — the clock was left running over lunch.** `/ts stop 12:30` stops it at the time you
actually left: *Stopped billing (3:15).*

**14:10 — webshop.** `/ts webshop 14:05` starts it five minutes in the past. A past time is
allowed today, as long as it is not in the future and does not fall inside time already logged.

**16:20 — where does the day stand?** A bare `/ts` answers in the chat and opens the pane:

```
Running: webshop since 14:05 (2:15)
Today: billing 3:15 · webshop 2:15 · admin 0:25
Dev (Claude sessions): billing 2:10 · webshop 1:25
```

The same day in the browser report (`/ts web`):

![The day in the report](images/report-day.png)

Each card is one project: its first start and last end, your own time, and in blue the
development time of the Claude sessions in its repositories. The green dot and the green session
are the running clock.

## The status line

`⏱ webshop 2:15 · today 2:15` — the running session and, after `today`, your own time on that
project today including it. Every session reads the clock again every 30 seconds, so a switch made
in one session shows in all of them. With the clock stopped there is no entry.

A session running for more than 10 hours gets a `⚠`: most likely a clock left running overnight.
The clock never stops on its own; stop it with the time you actually finished (`/ts stop 18:30`)
— a time earlier than the session's start is refused.

## The pane

The **Timesheet** pane opens beside the other mods' panes when a session starts, and again on a
bare `/ts`. It shows one day:

- **The header** — the day, with `◀` to go back; on a past day `▶` and *Today* come back. On the
  right, the day's own and dev totals, the clock button, `🌐`, which opens the browser report, and
  `🖥`, which opens the desktop app.
- **The clock button** — today, with the clock stopped, `▶` lists the projects: picking one starts
  the clock, as `/ts <project>` does. When this session's repository is in no project yet, the list
  starts with `+ <repo>`: it adds the repository as a project named after it, as
  `/ts add <repo> here`, and starts the clock on it, with the same refusals (a name already taken,
  or a word of `/ts`). With the clock running it is `■`, which stops it as `/ts stop`. A project
  picked while the clock runs on another is a switch.
- **One card per project** worked on that day, in the order work started. `●` is a project with
  clock time (green while it runs), `○` one with development time only. On today's cards, `■`
  stops the running clock and `▶` starts — or switches to — another project.
- **The sessions** — `▸` on a card opens its sessions, `from–to` and their length; the running one
  reads `–now`.
- **Start:** — at the bottom, today, a `▶` for each project with no card yet.

A refused action shows its message in red.

### Correcting the time

The clock records what you told it; the pane fixes what you forgot.

- `✎` on a session edits its times in place: *From*, *To*, then Enter or *Save*.
- `+ session` on a card adds time the clock missed — the meeting you forgot to start it for.
- `✕` deletes a session, after *Delete this session?*.

An edited or added session must last at least a minute, stay in its day (`24:00` ends it at
midnight), end by now, and overlap neither another clock session nor the running one. The running
session is not edited: stop it first. On mobile the pane starts, stops and deletes, but has no
fields to edit with.

Only the clock's own lines are ever changed. The development sessions that forge-desk logged are
read, never rewritten.

## The browser report

`/ts web`, or `🌐` in the pane, opens `~/.claude/timesheet/report.html`: a read-only page with
three views. It reloads itself every minute and keeps the view and the period you are on. Start,
stop and corrections stay in the pane and in `/ts`: the page has no server and writes nothing.

**Day** — the pane's cards, sessions shown, no buttons (above).

**Week** — Monday to Sunday, one row per project: your own time per day, with development time
beneath it in blue, and the totals per project and per day.

![The week in the report](images/report-week.png)

**Month** — own time, development time and days worked per project, with a bar for each, then a
calendar of the daily totals.

![The month in the report](images/report-month.png)

`◀` and `▶` move by a day, a week or a month; *Today* comes back. The period is in the page's
address (`#week/2026-11-30`), so a bookmark opens it again. Times are shown as they are, in
`h:mm`, never rounded.

### As a desktop app

The same report exists as a Claude artifact that installs as an app. The app reads your files, a
permission Claude grants only on an artifact of your own organization, so you publish your own copy:

1. `/timesheet:ts-app` publishes `artifact/index.html` as your artifact and writes its link to
   `~/.claude/timesheet/app.json` (run it again after updating the plugin, to update the app).
2. Open the link in the Claude desktop app and choose **Install as app**.
3. From then on `/ts app`, or `🖥` beside `🌐` in the pane, opens it; before it is installed they
   give you the link again.

On first launch it asks for file access (*Allow reading*): it reads
`~/.claude/timelog` and `~/.claude/timesheet` and writes nothing. Unlike `report.html` it reads the
files itself every 30 s, so it is current even with no Claude Code session running, and a menu bar
item shows the running project (`● webshop 2:15`) or today's own time, with today's projects in its
menu. In a browser it only offers to install: a web page cannot read your disk. The data never
leaves your Mac; the artifact holds only the page.

## Own time and development time

The two figures answer different questions and are kept apart everywhere:

| | Own time | Development time |
|---|---|---|
| Comes from | the clock: `/ts` and the pane | forge-desk, one line per active stretch of a Claude session |
| Means | the time you say you spent on the project | the time Claude sessions were at work in its repositories |
| Overlaps | never: one clock, one project at a time | sessions on one project count once; on different projects, each in full |

A development line goes to the project that holds its repository; a repository in no project
gets a card of its own under its name, with development time only. Two chats on the same project,
10:00–10:20 and 10:10–10:30, make 30 minutes; a chat on another project in the same half hour adds
its own time beside them. So a day's development total can exceed the hours of the day, and your
own time is never inflated by it.

## With forge-desk and p2kit

All three tools meet in one folder, `~/.claude/timelog/`, one file per day, one interval per line.
Each tool appends its own lines and never rewrites the others'; the format and the rules for
overlapping time are in [The time log](timelog.md), which this project owns.

- **[forge-desk](https://github.com/dgpaci/forge-desk)** writes the development sessions
  (`source: forge-desk`, `kind: dev`), with the issue or pull request the session was opened on.
- **timesheet** writes your own time (`source: timesheet`, `kind: desk`), with the project's name
  and its repository.
- **[p2kit](https://github.com/dgpaci/p2kit)** reads the log to fill each person's timesheet in a
  project's `.pm/`, rounding there, not here. Its desk has a clock of its own: while both exist, use
  one of them. p2kit ranks this clock's lines below its own, so time logged by both is not counted
  twice in its timesheets.

## Where things are

| File | What |
|---|---|
| `~/.claude/timesheet/projects.json` | your project list |
| `~/.claude/timesheet/clock.json` | the running clock; absent when stopped |
| `~/.claude/timesheet/report.html` | the browser report, rewritten every 30 s once it exists |
| `~/.claude/timesheet/app.json` | your copy of the desktop app, written by `/timesheet:ts-app` |
| `~/.claude/timelog/<yyyy-mm-dd>.jsonl` | the shared time log |

Everything stays on your machine, in your home folder, outside any repository.
