// The data the timesheet keeps in the home folder (docs/design.md → Data, docs/timelog.md).

/** One project of the personal list: non-repo work has no remotes. Remotes are `host/owner/repo`, lower-cased. */
export type Project = {
  name: string
  remotes: string[]
}

/** `~/.claude/timesheet/projects.json`. */
export type ProjectList = {
  projects: Project[]
}

/** `~/.claude/timesheet/clock.json`, the running clock: absent when stopped. `start` is ISO 8601 with offset. */
export type Clock = {
  start: string
  project: string
  remote: string | null
}

/** One line of a day file of the time log. Other tools write other `kind`s and `source`s, and may add fields. */
export type TimelogLine = {
  start: string
  end: string
  remote: string | null
  ref: string | null
  kind: string
  source: string
  project?: string
}

/** What the pane draws: the shown day read from the files, refreshed every 30 s and after each action. */
export type DaySnapshot = {
  day: string
  // The time the snapshot was taken, ms: the running session is drawn up to it.
  takenAt: number
  clock: Clock | null
  projects: Project[]
  // The day's clock lines (`source: timesheet`) and development lines (`source: forge-desk`).
  lines: TimelogLine[]
}

/** A session being edited in the pane: `key` is the line's `start|end`, `new:<project>` for a session being added. */
export type SessionDraft = {
  key: string
  from: string
  to: string
  error: string
}

declare module 'claude-code' {
  interface PluginState {
    timesheet: {
      // The day shown, `yyyy-mm-dd`; '' is today.
      day: Shaped<string>
      snapshot: Shaped<DaySnapshot | null>
      // The project whose card is open, '' for none.
      open: Shaped<string>
      draft: Shaped<SessionDraft | null>
      // The last refused action's message, '' for none.
      notice: Shaped<string>
      // The header's ▶ was pressed: the projects to start the clock on are shown.
      picking: Shaped<boolean>
    }
  }
}
