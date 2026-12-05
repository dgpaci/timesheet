import type { EngineInterface } from 'claude-code'

import type { Clock, Project } from '../types'
import { loadProjects, readClock, TimesheetError } from './clock'
import type { Card } from './pane'
import { getCards, shiftDay } from './pane'
import type { ReadLine } from './timelog'
import { DEV_SOURCE, getDay, getTimelogDir, parseDay, SOURCE, toLocalIso } from './timelog'

// The browser report, under the home folder: written by the mod, read-only in the browser.
export const REPORT_PATH = '.claude/timesheet/report.html'
// The page reloads itself this often, keeping the view and period of its URL hash.
export const RELOAD_MS = 60 * 1000
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/

/** One project's time over a period: own and development seconds, one entry per day of the period. */
export type PeriodRow = { project: string; own: number[]; dev: number[] }

/** What the page draws: each day's cards, and the rows of each week (by its Monday) and month (`yyyy-mm`) with time. */
export type ReportData = {
  today: string
  takenAt: string
  reloadMs: number
  days: Record<string, Card[]>
  weeks: Record<string, PeriodRow[]>
  months: Record<string, PeriodRow[]>
}

/** The days of the week of `day`, Monday to Sunday. */
export function getWeekDays(day: string): string[] {
  const monday = shiftDay(day, -((new Date(`${day}T12:00:00`).getDay() + 6) % 7))

  return Array.from({ length: 7 }, (_, index) => shiftDay(monday, index))
}

/** The days of the month of `day`. */
export function getMonthDays(day: string): string[] {
  const month = day.slice(0, 7)
  const days: string[] = []
  for (let one = `${month}-01`; one.startsWith(month); one = shiftDay(one, 1)) days.push(one)

  return days
}

/** The period's rows from the days' cards, by own time then development time; a project with less than a minute is left out. */
export function getPeriodRows(days: string[], cards: Record<string, Card[]>): PeriodRow[] {
  const rows = new Map<string, PeriodRow>()
  days.forEach((day, index) => {
    for (const card of cards[day] ?? []) {
      const row = rows.get(card.project) ?? { project: card.project, own: days.map(() => 0), dev: days.map(() => 0) }
      row.own[index] = (row.own[index] ?? 0) + card.ownSeconds
      row.dev[index] = (row.dev[index] ?? 0) + card.devSeconds
      rows.set(card.project, row)
    }
  })
  const sum = (seconds: number[]): number => seconds.reduce((total, one) => total + one, 0)

  return [...rows.values()]
    .filter(row => sum(row.own) + sum(row.dev) >= 60)
    .sort((a, b) => sum(b.own) - sum(a.own) || sum(b.dev) - sum(a.dev))
}

/** The report from the day files' lines: the cards of each day with time, the running clock on today's. */
export function getReportData(lines: Record<string, ReadLine[]>, projects: Project[], clock: Clock | null, now: number): ReportData {
  const today = getDay(now)
  const days: Record<string, Card[]> = {}
  for (const day of new Set([...Object.keys(lines), today])) {
    const cards = getCards({ day, takenAt: now, clock, projects, lines: lines[day] ?? [] })
    if (cards.length) days[day] = cards
  }
  const weeks: Record<string, PeriodRow[]> = {}
  const months: Record<string, PeriodRow[]> = {}
  for (const day of Object.keys(days)) {
    const week = getWeekDays(day)
    weeks[week[0] ?? day] ??= getPeriodRows(week, days)
    months[day.slice(0, 7)] ??= getPeriodRows(getMonthDays(day), days)
  }

  return { today, takenAt: toLocalIso(now), reloadMs: RELOAD_MS, days, weeks, months }
}

// Past days as last read, by day: read again only when the file's size or time changed (an edit may keep the size).
const pastDays = new Map<string, { size: number; mtimeMs: number; lines: ReadLine[] }>()

/** The clock's and forge-desk's lines of every day file; today's is always read again. */
export async function readAllDays($: EngineInterface, home: string, today: string): Promise<Record<string, ReadLine[]>> {
  const dir = getTimelogDir(home)
  const entries = await $.fs.list(dir).catch(() => [])
  const days: Record<string, ReadLine[]> = {}
  for (const entry of entries) {
    const day = DAY_FILE.exec(entry.name)?.[1]
    if (!day || entry.kind !== 'file') continue
    const cached = pastDays.get(day)
    if (day !== today && cached?.size === entry.size && cached.mtimeMs === entry.mtimeMs) {
      days[day] = cached.lines
      continue
    }
    // A file that cannot be read (gone between the listing and the read) keeps its last reading, else is left out.
    const text = await $.fs.read(`${dir}/${entry.name}`).catch(() => undefined)
    if (text === undefined) {
      if (cached) days[day] = cached.lines
      continue
    }
    const read = parseDay(text).filter(line => line.source === SOURCE || line.source === DEV_SOURCE)
    pastDays.set(day, { size: entry.size, mtimeMs: entry.mtimeMs, lines: read })
    days[day] = read
  }

  return days
}

/** The report's data as the files stand now. */
export async function loadReport($: EngineInterface): Promise<ReportData> {
  const home = (await $.env.get('HOME')) ?? ''
  const now = await $.clock.now()

  return getReportData(await readAllDays($, home, getDay(now)), await loadProjects($, home), (await readClock($, home)) ?? null, now)
}

const STYLE = `
:root { color-scheme: light dark; --bg: #fafaf9; --fg: #1c1917; --muted: #78716c; --line: #e7e5e4; --card: #fff; --own: #1c1917; --dev: #0e7490; --run: #15803d; --tint: #ecfeff; }
@media (prefers-color-scheme: dark) { :root { --bg: #1c1917; --fg: #f5f5f4; --muted: #a8a29e; --line: #44403c; --card: #292524; --own: #f5f5f4; --dev: #67e8f9; --run: #4ade80; --tint: #164e63; } }
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); }
.top { position: sticky; top: 0; background: var(--bg); border-bottom: 1px solid var(--line); padding: 12px 24px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; z-index: 1; }
h1 { font-size: 16px; margin: 0 8px 0 0; }
.tabs { display: flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.tabs button { border: 0; background: transparent; color: var(--fg); padding: 5px 14px; font: inherit; cursor: pointer; }
.tabs button.on { background: var(--fg); color: var(--bg); }
.nav { display: flex; align-items: center; gap: 6px; }
.nav button { border: 1px solid var(--line); background: var(--card); color: var(--fg); border-radius: 6px; padding: 3px 9px; font: inherit; cursor: pointer; }
.nav button:disabled { opacity: .35; cursor: default; }
.nav .label { font-weight: 600; min-width: 190px; text-align: center; }
.nav .plain { border: 0; background: none; color: var(--dev); }
.total { margin-left: auto; color: var(--muted); }
.total b { color: var(--fg); }
.dev { color: var(--dev); }
.stamp { color: var(--muted); font-size: 12px; }
main { padding: 20px 24px; max-width: 1100px; }
.caption { color: var(--muted); font-size: 12px; margin: 0 0 10px; }
.empty-note { color: var(--muted); }
.cards { display: grid; gap: 10px; max-width: 640px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; }
.card .head { display: flex; align-items: baseline; gap: 10px; }
.card .name { font-weight: 600; flex: 1; overflow-wrap: anywhere; }
.card .range { color: var(--muted); }
.dot { color: var(--muted); } .dot.run { color: var(--run); }
.sessions { margin: 6px 0 0 20px; display: grid; grid-template-columns: auto auto; justify-content: start; column-gap: 18px; color: var(--muted); }
.sessions .run { color: var(--run); }
.note { margin: 6px 0 0 20px; color: var(--muted); font-style: italic; }
table { border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
th, td { padding: 7px 12px; border-bottom: 1px solid var(--line); text-align: right; white-space: nowrap; vertical-align: top; }
th { font-weight: 600; color: var(--muted); font-size: 12px; }
th:first-child, td:first-child { text-align: left; }
td .d { display: block; font-size: 12px; color: var(--dev); }
td.none { color: var(--line); }
td.today.none { color: var(--muted); }
th.today { color: var(--fg); background: var(--tint); }
td.today { background: color-mix(in srgb, var(--tint) 45%, transparent); }
tr.sum td { font-weight: 600; border-bottom: 0; }
td.tot { border-left: 1px solid var(--line); font-weight: 600; }
.bar { width: 180px; text-align: left; }
.bar i { display: inline-block; height: 8px; border-radius: 4px; vertical-align: middle; }
.bar i.o { background: var(--own); } .bar i.v { background: var(--dev); margin-left: 2px; }
.cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; max-width: 760px; margin-top: 22px; }
.cal .h { color: var(--muted); font-size: 12px; text-align: center; }
.cal .c { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; min-height: 58px; }
.cal .c.out { visibility: hidden; }
.cal .c.today { outline: 2px solid var(--dev); }
.cal .n { font-size: 11px; color: var(--muted); }
.cal .o { font-weight: 600; }
.cal .v { font-size: 12px; color: var(--dev); }
.legend { margin-top: 14px; color: var(--muted); font-size: 12px; display: flex; gap: 16px; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; vertical-align: middle; margin-right: 4px; }
`

// The page's own code: draws the view and period of the URL hash (`#week`, `#week/2026-11-30`) from the embedded data.
const SCRIPT = `
const data = JSON.parse(document.getElementById('data').textContent)
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const VIEWS = ['day', 'week', 'month']
const MINUTE = 60
const pad = n => String(n).padStart(2, '0')
const parse = day => new Date(day + 'T12:00:00')
const format = at => at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate())
const shift = (day, days) => { const at = parse(day); at.setDate(at.getDate() + days); return format(at) }
const monday = day => shift(day, -((parse(day).getDay() + 6) % 7))
const shiftMonth = (month, months) => { const at = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + months, 1); return at.getFullYear() + '-' + pad(at.getMonth() + 1) }
const weekDays = start => [0, 1, 2, 3, 4, 5, 6].map(n => shift(start, n))
const monthDays = month => { const days = []; for (let day = month + '-01'; day.startsWith(month); day = shift(day, 1)) days.push(day); return days }
const duration = seconds => { const minutes = Math.floor(seconds / 60); return Math.floor(minutes / 60) + ':' + pad(minutes % 60) }
const short = day => { const at = parse(day); return WEEKDAYS[at.getDay()] + ' ' + at.getDate() + ' ' + MONTHS[at.getMonth()].slice(0, 3) }
const long = day => short(day) + ' ' + parse(day).getFullYear()
const hhmm = iso => iso.slice(11, 16)
const sum = list => list.reduce((total, n) => total + n, 0)

function h(tag, className, ...children) {
  const element = document.createElement(tag)
  if (className) element.className = className
  for (const child of children) if (child !== null && child !== undefined && child !== false) element.append(child)
  return element
}

function getState() {
  const [view, key] = location.hash.slice(1).split('/')
  return VIEWS.includes(view) ? { view, key: key || '' } : { view: 'day', key: '' }
}
const current = view => view === 'day' ? data.today : view === 'week' ? monday(data.today) : data.today.slice(0, 7)
const go = (view, key) => { location.hash = view + (key && key !== current(view) ? '/' + key : '') }
function move(state, key, step) {
  const next = state.view === 'day' ? shift(key, step) : state.view === 'week' ? shift(key, 7 * step) : shiftMonth(key, step)
  go(state.view, next)
}

function totals(own, dev) {
  return [h('b', '', duration(own)), dev >= MINUTE ? h('span', 'dev', ' · dev ' + duration(dev)) : '']
}

function drawDay(key) {
  const cards = data.days[key] || []
  const body = h('div', '', h('p', 'caption', 'Own time per project, as the pane shows it — read-only: start, stop and edits stay in the pane and /ts.'))
  if (!cards.length) body.append(h('p', 'empty-note', 'Nothing logged on this day.'))
  const list = h('div', 'cards')
  for (const card of cards) {
    const first = card.sessions[0]
    const last = card.sessions[card.sessions.length - 1]
    const range = first ? hhmm(first.start) + '–' + (last.isRunning ? 'now' : hhmm(last.end)) : ''
    const head = h('div', 'head',
      h('span', card.isRunning ? 'dot run' : 'dot', card.sessions.length ? '●' : '○'),
      h('span', 'name', card.project),
      h('span', 'range', range),
      card.ownSeconds > 0 ? h('span', '', duration(card.ownSeconds)) : null,
      card.devSeconds >= MINUTE ? h('span', 'dev', 'dev ' + duration(card.devSeconds)) : null)
    const sessions = card.sessions.length
      ? h('div', 'sessions', ...card.sessions.flatMap(one => [
        h('span', '', hhmm(one.start) + '–' + (one.isRunning ? 'now' : hhmm(one.end))),
        h('span', one.isRunning ? 'run' : '', duration(one.seconds)),
      ]))
      : h('div', 'note', 'Development time only: no clock session.')
    list.append(h('div', 'card', head, sessions))
  }
  body.append(list)
  return { label: (key === data.today ? 'Today · ' : '') + long(key), body, own: sum(cards.map(card => card.ownSeconds)), dev: sum(cards.map(card => card.devSeconds)) }
}

function cell(own, dev, className) {
  if (own < MINUTE && dev < MINUTE) return h('td', (className + ' none').trim(), '·')
  return h('td', className, own >= MINUTE ? duration(own) : '\u00a0', dev >= MINUTE ? h('span', 'd', duration(dev)) : null)
}

function drawWeek(key) {
  const days = weekDays(key)
  const rows = data.weeks[key] || []
  const isToday = day => day === data.today ? 'today' : ''
  const table = h('table', '', h('tr', '', h('th', '', 'Project'), ...days.map(day => h('th', isToday(day), short(day).slice(0, -4))), h('th', '', 'Week')))
  for (const row of rows) table.append(h('tr', '', h('td', '', row.project), ...days.map((day, i) => cell(row.own[i], row.dev[i], isToday(day))), cell(sum(row.own), sum(row.dev), 'tot')))
  const own = days.map((_, i) => sum(rows.map(row => row.own[i])))
  const dev = days.map((_, i) => sum(rows.map(row => row.dev[i])))
  if (rows.length) table.append(h('tr', 'sum', h('td', '', 'Total'), ...days.map((day, i) => cell(own[i], dev[i], isToday(day))), cell(sum(own), sum(dev), 'tot')))
  const body = h('div', '', h('p', 'caption', 'Own time per project and day; development time (Claude sessions) beneath it, in blue.'), rows.length ? table : h('p', 'empty-note', 'Nothing logged in this week.'))
  const end = days[6]
  const label = short(key) + ' – ' + short(end) + ' ' + parse(end).getFullYear()
  return { label, body, own: sum(own), dev: sum(dev) }
}

function drawMonth(key) {
  const days = monthDays(key)
  const rows = data.months[key] || []
  const own = days.map((_, i) => sum(rows.map(row => row.own[i])))
  const dev = days.map((_, i) => sum(rows.map(row => row.dev[i])))
  const busy = (ownList, devList) => ownList.filter((seconds, i) => seconds + devList[i] >= MINUTE).length
  const widest = Math.max(1, ...rows.map(row => sum(row.own) + sum(row.dev)))
  const width = seconds => Math.round(180 * seconds / widest) + 'px'
  const table = h('table', '', h('tr', '', h('th', '', 'Project'), h('th', '', 'Own'), h('th', '', 'Dev'), h('th', '', 'Days'), h('th', 'bar', '')))
  for (const row of rows) {
    const bar = h('td', 'bar')
    if (sum(row.own) >= MINUTE) { const i = h('i', 'o'); i.style.width = width(sum(row.own)); bar.append(i) }
    if (sum(row.dev) >= MINUTE) { const i = h('i', 'v'); i.style.width = width(sum(row.dev)); bar.append(i) }
    table.append(h('tr', '', h('td', '', row.project), h('td', '', sum(row.own) >= MINUTE ? duration(sum(row.own)) : ''), h('td', 'dev', sum(row.dev) >= MINUTE ? duration(sum(row.dev)) : ''), h('td', '', String(busy(row.own, row.dev))), bar))
  }
  if (rows.length) table.append(h('tr', 'sum', h('td', '', 'Total'), h('td', '', duration(sum(own))), h('td', 'dev', sum(dev) >= MINUTE ? duration(sum(dev)) : ''), h('td', '', String(busy(own, dev))), h('td', '', '')))
  const calendar = h('div', 'cal', ...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => h('div', 'h', name)))
  for (let n = (parse(days[0]).getDay() + 6) % 7; n > 0; n--) calendar.append(h('div', 'c out'))
  days.forEach((day, i) => calendar.append(h('div', day === data.today ? 'c today' : 'c',
    h('div', 'n', String(parse(day).getDate())),
    own[i] >= MINUTE ? h('div', 'o', duration(own[i])) : null,
    dev[i] >= MINUTE ? h('div', 'v', 'dev ' + duration(dev[i])) : null)))
  const legend = h('div', 'legend', h('span', '', h('i', ''), 'own time (the clock)'), h('span', '', h('i', ''), 'development time (Claude sessions)'))
  legend.children[0].firstChild.style.background = 'var(--own)'
  legend.children[1].firstChild.style.background = 'var(--dev)'
  const label = MONTHS[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4)
  const body = h('div', '', h('p', 'caption', label + ' — totals per project, then the days of the month.'), rows.length ? table : h('p', 'empty-note', 'Nothing logged in this month.'), calendar, legend)
  return { label, body, own: sum(own), dev: sum(dev) }
}

function draw() {
  const state = getState()
  const key = state.key || current(state.view)
  const shown = state.view === 'day' ? drawDay(key) : state.view === 'week' ? drawWeek(key) : drawMonth(key)
  const isCurrent = key === current(state.view)
  const tabs = h('div', 'tabs', ...VIEWS.map(view => {
    const button = h('button', view === state.view ? 'on' : '', view[0].toUpperCase() + view.slice(1))
    button.onclick = () => go(view, '')
    return button
  }))
  const previous = h('button', '', '◀')
  previous.onclick = () => move(state, key, -1)
  const next = h('button', '', '▶')
  next.disabled = isCurrent
  next.onclick = () => move(state, key, 1)
  const today = h('button', 'plain', 'Today')
  today.onclick = () => go(state.view, '')
  const nav = h('div', 'nav', previous, h('span', 'label', shown.label), next, isCurrent ? null : today)
  document.getElementById('top').replaceChildren(h('h1', '', 'Timesheet'), tabs, nav,
    h('div', 'total', ...totals(shown.own, shown.dev)),
    h('div', 'stamp', 'updated ' + (data.takenAt.slice(0, 10) === format(new Date()) ? '' : short(data.takenAt.slice(0, 10)) + ' ') + hhmm(data.takenAt) + ' · reloads every minute'))
  document.getElementById('main').replaceChildren(shown.body)
}

window.addEventListener('hashchange', draw)
draw()
setTimeout(() => location.reload(), data.reloadMs)
`

const embed = (value: unknown): string => JSON.stringify(value).replaceAll('<', '\\u003c')

/** The whole report page: the data embedded as JSON, drawn by the page's own script. */
export function renderReport(data: ReportData): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Timesheet</title>
<style>${STYLE}</style>
</head>
<body>
<div class="top" id="top"></div>
<main id="main"></main>
<script type="application/json" id="data">${embed(data)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`
}

async function getReportPath($: EngineInterface): Promise<string> {
  return `${(await $.env.get('HOME')) ?? ''}/${REPORT_PATH}`
}

/**
 * Rewrites the report page from the files as they stand. Every session writes it, and the browser may reload it at any
 * time: the page is written beside it and moved over it, so a reader never finds it part written.
 */
export async function writeReport($: EngineInterface): Promise<void> {
  const { exitCode, stderr } = await $.process.run(['sh', '-c', 'mkdir -p "${1%/*}" && { cat > "$1.$$" && mv "$1.$$" "$1" || { rm -f "$1.$$"; exit 1; }; }', 'sh', await getReportPath($)], {
    stdin: renderReport(await loadReport($)),
  })
  if (exitCode !== 0) throw new TimesheetError(`the report was not written: ${stderr.trim()}`)
}

/** Rewrites the report at a refresh tick, only once it has been opened: a page nobody opened is not kept fresh. */
export async function refreshReport($: EngineInterface): Promise<void> {
  if (await $.fs.exists(await getReportPath($))) await writeReport($)
}

/** Opens the report in the browser, written afresh first; a failure is refused with its reason. */
export async function openReport($: EngineInterface): Promise<void> {
  await writeReport($)
  const { exitCode, stderr } = await $.process.run(['open', await getReportPath($)])
  if (exitCode !== 0) throw new TimesheetError(`the report did not open: ${stderr.trim()}`)
}
