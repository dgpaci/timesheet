import type { EngineInterface } from 'claude-code'

import type { TimelogLine } from '../types'

// The day files, under the home folder: a contract between tools (docs/timelog.md).
export const TIMELOG_DIR = '.claude/timelog'
export const SOURCE = 'timesheet'
// The user's own declared time, the kind p2kit's desk clock writes too.
export const KIND = 'desk'
// The development sessions forge-desk records: shown beside the clock, never cut by it; a project's
// overlapping sessions count once.
export const DEV_SOURCE = 'forge-desk'
// Shorter than this, a start and stop is a slip: nothing is written.
export const MIN_SECONDS = 60

const pad = (n: number): string => String(Math.floor(n)).padStart(2, '0')

/** `ms` as ISO 8601 in local time with its offset: `2026-12-04T15:04:05+01:00`. */
export function toLocalIso(ms: number): string {
  const offset = -new Date(ms).getTimezoneOffset()
  const local = new Date(ms + offset * 60 * 1000).toISOString().slice(0, 19)
  const abs = Math.abs(offset)

  return `${local}${offset < 0 ? '-' : '+'}${pad(abs / 60)}:${pad(abs % 60)}`
}

/** The local day of `ms`, `yyyy-mm-dd`. */
export const getDay = (ms: number): string => toLocalIso(ms).slice(0, 10)

/** The local midnight that starts the day of `ms`. */
export function getMidnight(ms: number): number {
  const midnight = new Date(ms)
  midnight.setHours(0, 0, 0, 0)

  return midnight.getTime()
}

/** `[start, end]` cut at each local midnight, so each piece belongs to one day file. */
export function splitByDay(start: number, end: number): [number, number][] {
  const pieces: [number, number][] = []
  let from = start
  while (from < end) {
    const midnight = new Date(from)
    midnight.setHours(24, 0, 0, 0)
    const to = Math.min(end, midnight.getTime())
    pieces.push([from, to])
    from = to
  }

  return pieces
}

/**
 * The `host/owner/repo` key of a git remote URL (git@host:owner/repo.git, ssh://…, https://…), lower-cased
 * as forge-desk writes it; a key already in that form is kept. Undefined for anything else.
 */
export function getRemoteKey(url: string): string | undefined {
  const match =
    /^[\w.-]+@([\w.-]+):([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url) ??
    /^(?:ssh|https?):\/\/(?:[^@/]+@)?([\w.-]+)(?::\d+)?\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url) ??
    /^([\w-]+(?:\.[\w-]+)+)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url)

  return match ? `${match[1]}/${match[2]}/${match[3]}`.toLowerCase() : undefined
}

/** The clock's lines for `[start, end]`, grouped by day file; none when shorter than MIN_SECONDS. */
export function buildLines(start: number, end: number, project: string, remote: string | null): Record<string, TimelogLine[]> {
  const days: Record<string, TimelogLine[]> = {}
  if (end - start < MIN_SECONDS * 1000) return days
  for (const [from, to] of splitByDay(start, end)) {
    const line: TimelogLine = { start: toLocalIso(from), end: toLocalIso(to), remote, ref: null, kind: KIND, source: SOURCE, project }
    ;(days[line.start.slice(0, 10)] ??= []).push(line)
  }

  return days
}

/** The seconds covered by the intervals (ms), each stretch counted once however many intervals overlap it. */
export function getCoveredSeconds(intervals: [number, number][]): number {
  let total = 0
  let reached = -Infinity
  for (const [from, to] of [...intervals].sort((a, b) => a[0] - b[0])) {
    if (to <= reached) continue
    total += to - Math.max(from, reached)
    reached = to
  }

  return total / 1000
}

export const getTimelogDir =(home: string): string => `${home}/${TIMELOG_DIR}`

/** Appends the lines to their day files: one short `cat >>` per day, so concurrent writers never interleave. */
export async function appendLines($: EngineInterface, home: string, days: Record<string, TimelogLine[]>): Promise<void> {
  const dir = getTimelogDir(home)
  for (const [day, lines] of Object.entries(days)) {
    const { exitCode, stderr } = await $.process.run(['sh', '-c', 'mkdir -p "$1" && cat >> "$2"', 'sh', dir, `${dir}/${day}.jsonl`], {
      stdin: lines.map(line => JSON.stringify(line) + '\n').join(''),
    })
    if (exitCode !== 0) throw new Error(`time log not written: ${stderr.trim()}`)
  }
}

/** A day's lines that read, with start and end in ms; a line that does not read is skipped. */
export type ReadLine = TimelogLine & { from: number; to: number }

export function parseDay(text: string): ReadLine[] {
  const lines: ReadLine[] = []
  for (const row of text.split('\n')) {
    if (!row.trim()) continue
    try {
      const line = JSON.parse(row) as TimelogLine
      const from = Date.parse(line.start)
      const to = Date.parse(line.end)
      if (Number.isFinite(from) && Number.isFinite(to) && to > from) lines.push({ ...line, from, to })
    } catch {
      // A broken line is another tool's to fix: the day reads without it.
    }
  }

  return lines
}

export async function readDay($: EngineInterface, home: string, day: string): Promise<ReadLine[]> {
  try {
    return parseDay(await $.fs.read(`${getTimelogDir(home)}/${day}.jsonl`))
  } catch {
    return []
  }
}
