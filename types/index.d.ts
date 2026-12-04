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
