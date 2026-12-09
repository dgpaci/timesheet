// Renders the browser report with the fictional demo data of docs/guide.md: `npx tsx docs/demo/render-demo.mts <out.html>`.
// Serve the file on 127.0.0.1 and capture its views (#day, #week, #month) to refresh docs/images/.
import { mkdtempSync, writeFileSync } from 'node:fs'
import Module from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The pane's state atoms come from the Claude runtime, absent here: the report needs none of them.
const stub = join(mkdtempSync(join(tmpdir(), 'timesheet-demo-')), 'claude-code.cjs')
writeFileSync(stub, 'module.exports = { atom: () => ({}), read: () => undefined, update: () => undefined }\n')
const resolveFilename = (Module as any)._resolveFilename
;(Module as any)._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === 'claude-code' ? stub : resolveFilename.call(this, request, ...rest)
}

const REPO = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const pick = (mod: any, name: string) => mod[name] ?? mod.default?.[name]
const reportMod = await import(`${REPO}/hooks/report.ts`)
const timelogMod = await import(`${REPO}/hooks/timelog.ts`)
const getReportData = pick(reportMod, 'getReportData')
const renderReport = pick(reportMod, 'renderReport')
const parseDay = pick(timelogMod, 'parseDay')
const toLocalIso = pick(timelogMod, 'toLocalIso')

const TODAY = '2026-12-04'
const NOW = new Date(`${TODAY}T16:20:00`).getTime()
const WEBSHOP = 'github.com/acme/webshop'
const BILLING = 'github.com/acme/billing'
const projects = [
  { name: 'webshop', remotes: [WEBSHOP] },
  { name: 'billing', remotes: [BILLING] },
  { name: 'admin', remotes: [] },
  { name: 'meetings', remotes: [] },
]

const at = (day: string, time: string) => toLocalIso(new Date(`${day}T${time}:00`).getTime())
const own = (day: string, from: string, to: string, project: string, remote: string | null) =>
  ({ start: at(day, from), end: at(day, to), remote, ref: null, kind: 'desk', source: 'timesheet', project })
const dev = (day: string, from: string, to: string, remote: string, ref: string | null) =>
  ({ start: at(day, from), end: at(day, to), remote, ref, kind: 'dev', source: 'forge-desk' })

// A working day: admin first, a stretch on each repo with Claude sessions inside it, a meeting.
function workDay(day: string, n: number) {
  const main = n % 3 === 2 ? 'billing' : 'webshop'
  const other = main === 'webshop' ? 'billing' : 'webshop'
  const remote = (name: string) => (name === 'webshop' ? WEBSHOP : BILLING)
  const lines = [
    own(day, '08:45', '09:20', 'admin', null),
    own(day, '09:20', '12:40', main, remote(main)),
    dev(day, '09:35', '10:20', remote(main), '#42'),
    dev(day, '10:50', '11:05', remote(main), null),
    dev(day, '11:30', '12:25', remote(main), '#46'),
    own(day, '14:00', `${15 + (n % 2)}:${n % 2 ? '10' : '30'}`, other, remote(other)),
    dev(day, '14:20', '14:55', remote(other), '#7'),
  ]
  if (n % 2 === 0) lines.push(own(day, '15:30', '16:30', 'meetings', null))
  return lines
}

const days = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']
const files: Record<string, unknown[]> = Object.fromEntries(days.map((day, n) => [day, workDay(day, n)]))
// Today: the clock runs on webshop since 14:05, with a Claude session still going.
files[TODAY] = [
  own(TODAY, '08:50', '09:15', 'admin', null),
  own(TODAY, '09:15', '12:30', 'billing', BILLING),
  dev(TODAY, '09:30', '10:45', BILLING, '#7'),
  dev(TODAY, '11:10', '12:05', BILLING, '#9'),
  dev(TODAY, '14:15', '15:40', WEBSHOP, '#46'),
]
const clock = { start: at(TODAY, '14:05'), project: 'webshop', remote: WEBSHOP }

const lines = Object.fromEntries(Object.entries(files).map(([day, rows]) => [day, parseDay(rows.map(row => JSON.stringify(row)).join('\n'))]))
const out = process.argv[2] ?? 'report-demo.html'
writeFileSync(out, renderReport(getReportData(lines, projects, clock, NOW)))
console.log(`written ${out}`)
