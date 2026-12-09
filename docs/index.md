# timesheet

A personal clock for Claude Code. You say which project you start on and when you move to
another — start and end, nothing else — and the clock writes each stretch to the local time log,
`~/.claude/timelog/`.

The same log holds the Claude development sessions that
[forge-desk](https://github.com/dgpaci/forge-desk) records, so a day shows two figures side by
side: your **own time** on each project, from the clock, and the **development time** of your
Claude sessions in its repositories. [p2kit](https://github.com/dgpaci/p2kit) reads the log for
its project timesheets.

- `/ts` starts, switches and stops the clock from any session; the status line of every session
  shows the running project.
- The **Timesheet** pane shows a day as one card per project, with its sessions to correct.
- `/ts web` opens a read-only report in the browser: day, week and month.

Read on:

- [Guide](guide.md): setting up your projects, a worked day, the pane and the report, with
  screenshots.
- [The time log](timelog.md): the file format shared with forge-desk and p2kit, and how
  overlapping time is counted.
- [Design](design.md): the data, the model and the phases, for whoever works on the mod.
- [Source](https://github.com/dgpaci/timesheet#readme): installation and development.
