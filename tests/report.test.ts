import { expect, mock, test } from 'claude-code/testing'

import { getMonthDays, getReportData, getWeekDays, renderReport } from '../hooks/report'
import type { ReadLine } from '../hooks/timelog'
import { buildLines, parseDay, toLocalIso } from '../hooks/timelog'
import { REFRESH_MS } from '../hooks/register'
import type { Engine, On } from './helpers'
import { ANACI, MINUTE, T0, ts } from './helpers'

const PROJECTS = [{ name: 'anaci', remotes: [ANACI] }]
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const read = (...rows: object[]): ReadLine[] => parseDay(rows.map(row => JSON.stringify(row)).join('\n'))
const own = (project: string, from: number, to: number) =>
  ({ start: toLocalIso(from), end: toLocalIso(to), remote: null, ref: null, kind: 'desk', source: 'timesheet', project })
const dev = (remote: string, from: number, to: number) =>
  ({ start: toLocalIso(from), end: toLocalIso(to), remote, ref: null, kind: 'dev', source: 'forge-desk' })

test('a week runs Monday to Sunday, a month its own days', async () => {
  expect(getWeekDays('2026-12-04')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
  expect(getWeekDays('2026-12-06')[0]).toBe('2026-11-30')
  expect(getWeekDays('2026-12-07')[0]).toBe('2026-12-07')
  expect(getMonthDays('2026-02-10').length).toBe(28)
  expect(getMonthDays('2026-12-04').at(-1)).toBe('2026-12-31')
})

test('the weeks and months add up the days that fall in them', async () => {
  // Monday 30 Nov and Sunday 6 Dec share a week; Monday 7 Dec opens the next; 30 Nov is November's.
  const data = getReportData({
    '2026-11-30': read(own('anaci', new Date(2026, 10, 30, 9).getTime(), new Date(2026, 10, 30, 10).getTime())),
    '2026-12-06': read(own('anaci', at(6, 9), at(6, 9, 30))),
    '2026-12-07': read(own('anaci', at(7, 9), at(7, 9, 15))),
  }, PROJECTS, null, at(7, 18))
  expect(Object.keys(data.weeks).sort()).toEqual(['2026-11-30', '2026-12-07'])
  expect(data.weeks['2026-11-30']?.[0]?.own).toEqual([3600, 0, 0, 0, 0, 0, 1800])
  expect(data.weeks['2026-12-07']?.[0]?.own[0]).toBe(900)
  expect(data.months['2026-11']?.[0]?.own.reduce((a, b) => a + b, 0)).toBe(3600)
  expect(data.months['2026-12']?.[0]?.own.reduce((a, b) => a + b, 0)).toBe(2700)
  expect(data.months['2026-12']?.[0]?.own.length).toBe(31)
})

test('development time goes to the project holding its remote, else to the repository', async () => {
  const data = getReportData({
    '2026-12-04': read(dev(ANACI, T0, T0 + 40 * MINUTE), dev('github.com/dgpaci/p2kit', T0, T0 + 20 * MINUTE), dev('github.com/dgpaci/brief', T0, T0 + MINUTE / 2), { ...dev(ANACI, T0, T0 + MINUTE), source: 'p2kit-desk' }),
  }, PROJECTS, null, T0 + 60 * MINUTE)
  const cards = data.days['2026-12-04']
  // The day keeps every card, as the pane does; the week leaves out a project under a minute.
  expect(cards?.map(card => [card.project, card.devSeconds])).toEqual([['anaci', 2400], ['p2kit', 1200], ['brief', 30]])
  expect(data.weeks['2026-11-30']?.map(row => row.dev[4])).toEqual([2400, 1200])
})

test('overlapping sessions of one project count once, sessions of different projects each in full', async () => {
  // Two chats on anaci 0:00–0:20 and 0:10–0:30 make 30 minutes; p2kit 0:10–0:30 beside them keeps its 20.
  const data = getReportData({
    '2026-12-04': read(dev(ANACI, T0, T0 + 20 * MINUTE), dev(ANACI, T0 + 10 * MINUTE, T0 + 30 * MINUTE), dev(ANACI, T0 + 12 * MINUTE, T0 + 15 * MINUTE), dev('github.com/dgpaci/p2kit', T0 + 10 * MINUTE, T0 + 30 * MINUTE)),
  }, PROJECTS, null, T0 + 60 * MINUTE)
  expect(data.days['2026-12-04']?.map(card => [card.project, card.devSeconds])).toEqual([['anaci', 1800], ['p2kit', 1200]])
})

test('a session split at midnight counts on each of its days', async () => {
  const split = buildLines(at(4, 23, 30), at(5, 0, 45), 'anaci', null)
  const data = getReportData(
    Object.fromEntries(Object.entries(split).map(([day, rows]) => [day, read(...rows)])),
    PROJECTS, null, at(5, 12),
  )
  expect(data.days['2026-12-04']?.[0]?.ownSeconds).toBe(1800)
  expect(data.days['2026-12-05']?.[0]?.ownSeconds).toBe(2700)
  expect(data.weeks['2026-11-30']?.[0]?.own.slice(4, 6)).toEqual([1800, 2700])
})

test('the running clock shows on today only, and a day with nothing is left out', async () => {
  const clock = { start: toLocalIso(T0), project: 'anaci', remote: ANACI }
  const data = getReportData({ '2026-12-03': [] }, PROJECTS, clock, T0 + 30 * MINUTE)
  expect(Object.keys(data.days)).toEqual(['2026-12-04'])
  expect(data.days['2026-12-04']?.[0]).toMatchObject({ project: 'anaci', ownSeconds: 1800, isRunning: true })
})

test('the page embeds the data, and a name cannot close its data element', async () => {
  const data = getReportData({ '2026-12-04': read(own('a</script><b>', T0, T0 + 30 * MINUTE)) }, PROJECTS, null, T0 + 60 * MINUTE)
  const html = renderReport(data)

  expect(html).not.toContain('a</script><b>')
  expect(html).toContain('a\\u003c/script>\\u003cb>')
  const embedded = /<script type="application\/json" id="data">(.*)<\/script>/.exec(html)?.[1] ?? ''
  expect(JSON.parse(embedded)).toEqual(JSON.parse(JSON.stringify(data)))
})

const REPORT = '/h/.claude/timesheet/report.html'
const OLD_DAY = '/h/.claude/timelog/2026-11-02.jsonl'
const TODAY = '/h/.claude/timelog/2026-12-04.jsonl'

/** A session over an in-memory home `/h` whose time log folder lists `entries`; returns the reads and the commands run. */
async function setUpReport(on: On, $: Engine, entries: { name: string; kind: 'file'; size: number; mtimeMs: number; isLink: boolean }[]) {
  const files: Record<string, string> = { [OLD_DAY]: JSON.stringify(own('anaci', T0 - 30 * 24 * 60 * MINUTE, T0 - 30 * 24 * 60 * MINUTE + 20 * MINUTE)), [TODAY]: JSON.stringify(own('anaci', T0, T0 + 10 * MINUTE)) }
  const reads: string[] = []
  const runs: (readonly string[])[] = []
  const state = { isOpenBroken: false, isGone: [] as string[] }
  const clock = mock.clock(on, { now: T0 + 60 * MINUTE })
  on('env.get', () => ({ value: '/h' }))
  on('session.repo', () => ({ value: null }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.list', () => ({ value: entries }))
  on('fs.exists', (_, e) => ({ value: e.path in files }))
  on('fs.read', (_, e) => {
    reads.push(e.path)
    if (state.isGone.includes(e.path)) throw new Error('ENOENT')
    return { value: files[e.path] ?? '' }
  })
  on('fs.write', (_, e) => {
    files[e.path] = e.text
    return { value: undefined }
  })
  // The page is written with `sh … cat > tmp && mv`: here it lands at its path at once. `open` fails while `isOpenBroken`.
  on('process.run', (_, e) => {
    runs.push(e.argv)
    if (e.argv[0] === 'sh') files[e.argv.at(-1) ?? ''] = e.init?.stdin ?? ''
    const exitCode = e.argv[0] === 'open' && state.isOpenBroken ? 1 : 0
    return { value: { exitCode, stdout: '', stderr: exitCode ? 'no browser' : '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/h', surface: 'desktop', isInteractive: true })

  return { files, reads, runs, state, clock }
}

test('/ts web writes the report and opens it; a past day is read again only once its file changed', async ($, on) => {
  const entries = [
    { name: '2026-11-02.jsonl', kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false },
    { name: '2026-12-04.jsonl', kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false },
    { name: 'notes.txt', kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false },
  ]
  const { files, reads, runs } = await setUpReport(on, $, entries)
  const count = (path: string) => reads.filter(one => one === path).length
  expect((await ts($, { args: 'web' })).text).toBe('Opened the timesheet report in the browser.')
  expect(runs.at(-1)).toEqual(['open', REPORT])
  expect(files[REPORT]).toContain('"2026-11-02"')
  expect(files[REPORT]).toContain('"2026-12-04"')
  const first = count(OLD_DAY)
  await ts($, { args: 'web' })
  expect(count(OLD_DAY)).toBe(first)
  expect(count(TODAY)).toBeGreaterThan(1)
  entries[0] = { name: '2026-11-02.jsonl', kind: 'file', size: 10, mtimeMs: 2, isLink: false }
  await ts($, { args: 'web' })
  expect(count(OLD_DAY)).toBe(first + 1)
  expect(reads.some(one => one.endsWith('notes.txt'))).toBe(false)
})

test('/ts web says so when the browser does not open', async ($, on) => {
  const { state } = await setUpReport(on, $, [])
  state.isOpenBroken = true
  expect((await ts($, { args: 'web' })).text).toBe('the report did not open: no browser')
})

test('web and help are words of /ts: no project may take them', async ($, on) => {
  await setUpReport(on, $, [])
  expect((await ts($, { args: 'add web' })).text).toBe('"web" is a word of /ts: pick another name')
  expect((await ts($, { args: 'add help' })).text).toBe('"help" is a word of /ts: pick another name')
})

test('the rows of a period put own time first, then development time', async () => {
  const data = getReportData({
    '2026-12-04': read(dev('github.com/dgpaci/p2kit', T0, T0 + 300 * MINUTE), own('admin', T0, T0 + 10 * MINUTE), own('anaci', T0 + 10 * MINUTE, T0 + 70 * MINUTE)),
  }, PROJECTS, null, T0 + 400 * MINUTE)
  expect(data.weeks['2026-11-30']?.map(row => row.project)).toEqual(['anaci', 'admin', 'p2kit'])
})

test('a refresh tick rewrites the report only once it was opened', async ($, on) => {
  const { runs, clock } = await setUpReport(on, $, [{ name: '2026-12-04.jsonl', kind: 'file', size: 10, mtimeMs: 1, isLink: false }])
  const writes = () => runs.filter(argv => argv[0] === 'sh' && argv.at(-1) === REPORT).length
  await clock.advance(REFRESH_MS)
  expect(writes()).toBe(0)
  await ts($, { args: 'web' })
  await clock.advance(REFRESH_MS)
  expect(writes()).toBe(2)
})

test('a day file that cannot be read keeps its last reading, and the rest of the report is written', async ($, on) => {
  const entries = [
    { name: '2026-11-02.jsonl', kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false },
    { name: '2026-12-04.jsonl', kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false },
  ]
  const { files, state } = await setUpReport(on, $, entries)
  await ts($, { args: 'web' })
  entries[0] = { name: '2026-11-02.jsonl', kind: 'file', size: 11, mtimeMs: 2, isLink: false }
  state.isGone = [OLD_DAY, TODAY]
  files[REPORT] = ''
  expect((await ts($, { args: 'web' })).text).toBe('Opened the timesheet report in the browser.')
  expect(files[REPORT]).toContain('"2026-11-02"')
})
