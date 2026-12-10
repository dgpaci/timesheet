import type { Clock, Project } from '../types'
import { findByRemote } from './clock'
import type { ReadLine } from './timelog'
import { DEV_SOURCE, getCoveredSeconds, getMidnight, SOURCE } from './timelog'

// A session longer than this is likely a clock left running: the status line says so.
export const LONG_SESSION_SECONDS = 10 * 3600

/** Seconds as `h:mm`. */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60)

  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** The seconds of the running clock that fall in the day of `now`. */
export const getRunningToday = (clock: Clock, now: number): number => Math.max(0, now - Math.max(Date.parse(clock.start), getMidnight(now))) / 1000

/** Today's own time per project (the clock's lines, plus the running session), in seconds. */
export function getOwnTotals(lines: ReadLine[], clock: Clock | undefined, now: number): Map<string, number> {
  const totals = new Map<string, number>()
  for (const line of lines) {
    if (line.source === SOURCE && line.project) totals.set(line.project, (totals.get(line.project) ?? 0) + (line.to - line.from) / 1000)
  }
  if (clock) totals.set(clock.project, (totals.get(clock.project) ?? 0) + getRunningToday(clock, now))

  return totals
}

/**
 * Today's development time per project, from forge-desk's lines: a line goes to the project holding its remote, or
 * stays under the repository's name. A project's overlapping sessions count once; different projects each in full,
 * as the time log's rules say.
 */
export function getDevTotals(lines: ReadLine[], projects: Project[]): Map<string, number> {
  const intervals = new Map<string, [number, number][]>()
  for (const line of lines) {
    if (line.source !== DEV_SOURCE || !line.remote) continue
    const name = findByRemote(projects, line.remote)?.name ?? line.remote.split('/').at(-1) ?? line.remote
    intervals.set(name, [...(intervals.get(name) ?? []), [line.from, line.to]])
  }

  return new Map([...intervals].map(([name, list]) => [name, getCoveredSeconds(list)]))
}

/** The status line entry: `⏱ anaci 0:42 · today 3:15`, with ⚠ on a session that ran too long. */
export function getStatusText(clock: Clock, todaySeconds: number, now: number): string {
  const running = (now - Date.parse(clock.start)) / 1000
  const warning = running > LONG_SESSION_SECONDS ? ' ⚠' : ''

  return `⏱ ${clock.project} ${formatDuration(running)}${warning} · today ${formatDuration(todaySeconds)}`
}

const formatTotals = (totals: Map<string, number>): string =>
  [...totals].filter(([, seconds]) => seconds >= 60).sort((a, b) => b[1] - a[1]).map(([name, seconds]) => `${name} ${formatDuration(seconds)}`).join(' · ')

/** The answer of a bare `/ts`: the running session, then today's own and development time. */
export function getSummaryText(lines: ReadLine[], projects: Project[], clock: Clock | undefined, now: number): string {
  const head = clock
    ? `Running: ${clock.project} since ${clock.start.slice(11, 16)} (${formatDuration((now - Date.parse(clock.start)) / 1000)})`
    : 'The clock is stopped.'
  const own = formatTotals(getOwnTotals(lines, clock, now))
  const dev = formatTotals(getDevTotals(lines, projects))

  return [head, `Today: ${own || 'nothing yet'}`, ...(dev ? [`Dev (Claude sessions): ${dev}`] : [])].join('\n')
}
