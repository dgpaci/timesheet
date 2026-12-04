import type { EngineInterface } from 'claude-code'

import type { Clock, TimelogLine } from '../types'
import { TimesheetError } from './clock'
import { getMidnight, getTimelogDir, KIND, MIN_SECONDS, SOURCE, toLocalIso } from './timelog'

// A day file that grows while it is rewritten (another tool appended) is read again, this many times at most.
const MAX_TRIES = 3

/** The bytes of `text` in UTF-8, as `wc -c` counts the file holding it. */
export function getUtf8Length(text: string): number {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }

  return bytes
}

/** The key of a clock line in the pane: its start and end as written. */
export const getLineKey = (line: Pick<TimelogLine, 'start' | 'end'>): string => `${line.start}|${line.end}`

const isOwn = (line: TimelogLine): boolean => line.source === SOURCE

/** A day file split into the clock's lines and the other rows, kept verbatim. */
export function splitDayText(text: string): { own: TimelogLine[]; others: string[] } {
  const own: TimelogLine[] = []
  const others: string[] = []
  for (const row of text.split('\n')) {
    if (!row.trim()) continue
    try {
      const line = JSON.parse(row) as TimelogLine
      if (isOwn(line)) {
        own.push(line)
        continue
      }
    } catch {
      // Not ours to judge: kept as it is.
    }
    others.push(row)
  }

  return { own, others }
}

/** The day file with the other tools' rows as they were, then the clock's lines in time order. */
export const joinDayText = (others: string[], own: TimelogLine[]): string =>
  [...others, ...[...own].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map(line => JSON.stringify(line))].map(row => row + '\n').join('')

/**
 * Rewrites the clock's lines of a day file (docs/timelog.md → the edit path): the other tools' rows are copied as they
 * are, a temporary file is written beside it, and it replaces the day file only while the file has not grown since it
 * was read; else the day is read again.
 */
export async function rewriteDay($: EngineInterface, home: string, day: string, change: (own: TimelogLine[]) => TimelogLine[]): Promise<void> {
  const path = `${getTimelogDir(home)}/${day}.jsonl`
  const temp = `${path}.edit`
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    let text = ''
    try {
      text = await $.fs.read(path)
    } catch {
      text = ''
    }
    const { own, others } = splitDayText(text)
    await $.fs.write(temp, joinDayText(others, change(own)))
    const { exitCode } = await $.process.run([
      'sh', '-c', 'if [ -e "$1" ]; then size=$(wc -c < "$1" | tr -d " "); else size=0; fi; [ "$size" = "$2" ] && mv "$3" "$1"',
      'sh', path, String(getUtf8Length(text)), temp,
    ])
    if (exitCode === 0) return
  }
  await $.process.run(['rm', '-f', temp])
  throw new TimesheetError('the day file kept changing while it was edited: try again')
}

/** `hh:mm` of `day` as ms; `24:00` is the next midnight. */
export function parseDayTime(day: string, text: string): number {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(text.trim())
  const hours = Number(match?.[1])
  const minutes = Number(match?.[2])
  if (!match || hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) throw new TimesheetError(`"${text}": write the time as hh:mm`)
  const at = new Date(`${day}T00:00:00`)
  at.setHours(hours, minutes, 0, 0)

  return at.getTime()
}

/**
 * Checks a session `[from, to]` of `day` against the clock's other lines of that day, the running clock and now: it
 * must last a minute, stay in the day, end by now, and overlap neither another session nor the running one.
 */
export function checkSession(day: string, from: number, to: number, others: TimelogLine[], clock: Clock | null, now: number): void {
  const midnight = getMidnight(from)
  if (toLocalIso(from).slice(0, 10) !== day) throw new TimesheetError('the session must start on this day')
  if (to - from < MIN_SECONDS * 1000) throw new TimesheetError('a session lasts a minute at least, and ends after it starts')
  if (to > new Date(midnight).setHours(24, 0, 0, 0)) throw new TimesheetError('a session ends by midnight')
  if (to > now) throw new TimesheetError('the session ends in the future')
  const hit = others.find(line => Date.parse(line.start) < to && Date.parse(line.end) > from)
  if (hit) throw new TimesheetError(`it overlaps the session ${hit.start.slice(11, 16)}–${hit.end.slice(11, 16)} on ${hit.project ?? 'another project'}`)
  if (clock && to > Date.parse(clock.start)) throw new TimesheetError(`it overlaps the running session on ${clock.project}, from ${clock.start.slice(11, 16)}`)
}

/** Changes a session's times; the line keeps its project and remote. */
export async function editSession($: EngineInterface, home: string, day: string, key: string, from: number, to: number, clock: Clock | null, now: number): Promise<void> {
  await rewriteDay($, home, day, own => {
    const line = own.find(one => getLineKey(one) === key)
    if (!line) throw new TimesheetError('the session is no longer in the day file')
    checkSession(day, from, to, own.filter(one => one !== line), clock, now)
    return own.map(one => (one === line ? { ...one, start: toLocalIso(from), end: toLocalIso(to) } : one))
  })
}

/** Adds a session after the fact, on a project with the remote its clock would give it. */
export async function addSession(
  $: EngineInterface, home: string, day: string, project: string, remote: string | null, from: number, to: number, clock: Clock | null, now: number,
): Promise<void> {
  await rewriteDay($, home, day, own => {
    checkSession(day, from, to, own, clock, now)
    return [...own, { start: toLocalIso(from), end: toLocalIso(to), remote, ref: null, kind: KIND, source: SOURCE, project }]
  })
}

export async function deleteSession($: EngineInterface, home: string, day: string, key: string): Promise<void> {
  await rewriteDay($, home, day, own => {
    if (!own.some(one => getLineKey(one) === key)) throw new TimesheetError('the session is no longer in the day file')
    return own.filter(one => getLineKey(one) !== key)
  })
}
