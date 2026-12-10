# The time log

The time log is a contract between tools, and this plugin owns it. Any tool may append to it;
readers apply the rules below. It replaces the "Time log" section of p2kit's `docs/pm-schema.md`,
which describes the same files.

## Files

One file per local day, `~/.claude/timelog/<yyyy-mm-dd>.jsonl`, one interval per line:

```json
{"start": "2026-12-04T09:12:00+01:00", "end": "2026-12-04T10:40:00+01:00", "remote": "github.com/dgpaci/p2kit", "ref": "#85", "kind": "dev", "source": "forge-desk"}
```

- `start`, `end` — ISO 8601 with offset. An interval past local midnight is cut, each piece in the
  file of its own day.
- `remote` — the repository's origin as `host/owner/repo` (`git@hub.genro.com:anaci/anaci.git` →
  `hub.genro.com/anaci/anaci`), so every clone and worktree of a repository counts together; `null`
  for work outside a repository. Compare remotes ignoring case: forge-desk and this plugin write
  them lower-cased, p2kit lower-cases the host only.
- `ref` — the issue or pull request worked on (`#85`, `PR #12`), `null` for time on the project.
- `kind` — `dev` (a development session), `desk` (the user's own declared time), `meeting`.
- `source` — the tool that wrote it, below.
- `project` — optional: the project's name for this plugin's clock, the project's folder for
  p2kit's clock. Other fields are ignored.

A line that does not read (bad JSON, `end` before `start`, a `ref` that is not `#<n>` or
`PR #<n>`) is reported and skipped; a line whose `end` equals its `start` is skipped silently.

## Writers

| `source` | Writer | What |
| --- | --- | --- |
| `timesheet` | this plugin's clock (`/ts`) | the user's own time on a project, `kind: desk`, `ref: null`, `project` = its name |
| `forge-desk` | forge-desk | one line per active stretch of a Claude session in a repository, `kind: dev` |
| `p2kit-desk` | p2kit's desk clock | the PM's own time on a project, an issue or a meeting |
| `p2kit-manual` | p2kit's `/pm-log` | time recorded after the fact |
| `p2kit-presence` | p2kit's desk page | time the page saw the PM on a project's board, inferred |

Writers append: one short write per day file (`cat >>`), so concurrent writers never interleave.
A writer drops an interval under 60 s (a slip). No writer rewrites another's lines.

**The edit path.** This plugin's pane edits, adds and deletes its own lines after the fact. It
rewrites a day file only this way: read it, copy every other row verbatim, keep the `timesheet`
lines (changed) after them in time order, write `<day>.jsonl.edit`, and move it over the day file
only while the day file has the size it had when read; otherwise read it again. A line appended
by another tool meanwhile is therefore never lost. Readers must not rely on the order of lines.

## This plugin's clock

The running clock is `~/.claude/timesheet/clock.json`, `{ start, project, remote }`, absent when
stopped. Its lines are written when it stops (or switches), cut at midnight. `remote` is the
session's origin when it is one of the project's remotes, else the project's first remote, `null`
for a project with none. The project list is `~/.claude/timesheet/projects.json`,
`{ projects: [{ name, remotes }] }`.

## Reading a day: overlaps

The user's own time counts once. Where intervals overlap, each stretch goes to one interval:

1. declared time before inferred time — `p2kit-manual`, then the clocks (`p2kit-desk`,
   `timesheet`), then any other source, `p2kit-presence` last;
2. then an interval on an issue before one on the project;
3. then the latest started.

A Claude session (`source: forge-desk`) is never cut by the user's own time: it counts beside it.
Sessions on the same project count once — where they overlap, the stretch is counted a single time
(chats on it from 10:00 to 10:20 and from 10:10 to 10:30 make 30 minutes, not 40). Sessions on
different projects are parallel work: each counts in full on its own project, so a day's total
can exceed its elapsed hours. A reader that has no project list takes the `remote` as the project.

p2kit applies these rules today (`server/timelog.py`, `resolve_day`), and ranks `timesheet` with
the "any other source" group until it adopts this document. This plugin's views show only the
clock's lines, which never overlap one another (the pane refuses an edit that would), beside
forge-desk's, merged per project as above: they need the ranking only once they show p2kit's lines.
p2kit still sums a project's overlapping sessions until it adopts this rule.
