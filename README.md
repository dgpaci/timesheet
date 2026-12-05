# timesheet

A Claude Code mod for a personal timesheet. Say which project you start on and when you move to
another: the clock writes start and end to the local time log `~/.claude/timelog/`, shared with
forge-desk (which records your Claude development sessions there) and p2kit (which reads it for
project timesheets). The running project and its time show in the status line of every session.

## Use

```
/ts add anaci here          # a project, with this repository's origin
/ts add admin               # non-repo work
/ts anaci                   # start, or switch from the running project
/ts admin 14:30             # switch at a past time today
/ts here                    # the project of this session's repository
/ts stop [hh:mm]            # stop
/ts                         # today: own time per project, and Claude development time
/ts list · /ts rm <name>
/ts web                     # the report in the browser: day, week, month
```

Status line: `⏱ anaci 0:42 · today 3:15`.

The *Timesheet* pane, beside the other mods' panes, shows a day as one card per project: time
range, own time and Claude development time, `▶`/`■` to start, switch and stop, and the sessions
of a card to edit, add or delete. `◀`/`▶` move between days.

`/ts web`, or the pane's `🌐`, opens a read-only report in the browser: the day's cards, a week
grid of projects × days and a month summary, own time and Claude development time apart. It
reloads every minute; edits stay in the pane.

## Install while developing

```
claude --plugin-dir ~/sviluppo/claude/timesheet
```

or add the path to `CLAUDE_CODE_PLUGIN_DIRS`. Tests: `claude plugin test .`.

## Docs

- `docs/design.md` — design and phases (1: command and status line; 2: pane with the day's cards;
  3: browser report).
- `docs/timelog.md` — the time log contract and its overlap rules.
