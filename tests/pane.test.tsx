import { expect, test } from 'claude-code/testing'

import { formatDay, shiftDay } from '../hooks/pane'
import { toLocalIso } from '../hooks/timelog'
import type { Engine } from './helpers'
import { ANACI, CLOCK_FILE, DAY_FILE, lines, MINUTE, projects, PROJECTS_FILE, setUp, T0, ts } from './helpers'

const PANE = {
  plugin: 'timesheet',
  component: 'Pane',
  requestId: 'timesheet',
  surface: 'desktop',
  props: { title: 'Timesheet', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const own = (project: string, from: number, to: number, remote: string | null = null) =>
  JSON.stringify({ start: toLocalIso(from), end: toLocalIso(to), remote, ref: null, kind: 'desk', source: 'timesheet', project })
const dev = (remote: string, from: number, to: number) =>
  JSON.stringify({ start: toLocalIso(from), end: toLocalIso(to), remote, ref: null, kind: 'dev', source: 'forge-desk' })
const key = (from: number, to: number) => `${toLocalIso(from)}|${toLocalIso(to)}`

// 07:00–08:00 and 08:10–08:40 on anaci, Claude on anaci 07:30–08:30.
const DAY = [
  own('anaci', T0 - 120 * MINUTE, T0 - 60 * MINUTE, ANACI),
  dev(ANACI, T0 - 90 * MINUTE, T0 - 30 * MINUTE),
  own('anaci', T0 - 50 * MINUTE, T0 - 20 * MINUTE, ANACI),
].join('\n') + '\n'
const PROJECTS = projects({ name: 'anaci', remotes: [ANACI] }, { name: 'admin', remotes: [] })

async function mount($: Engine) {
  return $.ui.mount(PANE)
}

test('days move and read as dates', async () => {
  expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30')
  expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
  expect(formatDay('2026-12-04')).toBe('Fri 4 Dec 2026')
})

test('the day shows a card per project with its range, own and development time', async ($, on) => {
  await setUp(on, $, { ...PROJECTS, [DAY_FILE]: DAY })
  const ui = await mount($)
  expect((await ui.find({ type: 'Text', text: /^Today/ }))?.text).toBe('Today · Fri 4 Dec 2026')
  expect(await ui.find({ type: 'Text', text: '07:00–08:40' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '1:30' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'dev 1:00' })).toBeDefined()
  // admin has no activity today: it is offered to start.
  expect(await ui.find({ type: 'Button', key: 'start-idle:admin' })).toBeDefined()
  await ui.unmount()
})

test('the start and stop buttons drive the clock', async ($, on) => {
  const { files, clock, status } = await setUp(on, $, PROJECTS)
  const ui = await mount($)
  await ui.press({ key: 'start-idle:admin' })
  expect(JSON.parse(files[CLOCK_FILE] ?? '{}').project).toBe('admin')
  expect(status.at(-1)).toBe('⏱ admin 0:00 · today 0:00')
  await clock.set(T0 + 10 * MINUTE)
  await ui.press({ key: 'stop:admin' })
  expect(CLOCK_FILE in files).toBe(false)
  expect(lines(files[DAY_FILE]).map(line => [line.project, line.end])).toEqual([['admin', toLocalIso(T0 + 10 * MINUTE)]])
  await ui.unmount()
})

test('the header button starts the clock on a picked project, and stops it', async ($, on) => {
  const { files, clock } = await setUp(on, $, PROJECTS)
  const ui = await mount($)
  expect(await ui.find({ type: 'Button', key: 'pick:admin' })).toBeUndefined()
  await ui.press({ key: 'clock-start' })
  await ui.press({ key: 'pick:admin' })
  expect(JSON.parse(files[CLOCK_FILE] ?? '{}').project).toBe('admin')
  expect(await ui.find({ type: 'Button', key: 'pick:admin' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'clock-start' })).toBeUndefined()
  await clock.set(T0 + 10 * MINUTE)
  await ui.press({ key: 'clock-stop' })
  expect(CLOCK_FILE in files).toBe(false)
  expect(lines(files[DAY_FILE]).map(line => line.project)).toEqual(['admin'])
  expect(await ui.find({ type: 'Button', key: 'clock-start' })).toBeDefined()
  await ui.unmount()
})

test('the session’s repository in a project is not offered twice', async ($, on) => {
  await setUp(on, $, PROJECTS, `git@${ANACI.replace('/', ':')}.git`)
  const ui = await mount($)
  await ui.press({ key: 'clock-start' })
  expect(await ui.find({ type: 'Button', key: 'pick:anaci' })).toBeDefined()
  expect((await ui.findAll({ type: 'Button' })).filter(one => one.key?.startsWith('pick-new:'))).toHaveLength(0)
  await ui.unmount()
})

test('the session’s repository in no project is offered by its name, added and started', async ($, on) => {
  const { files } = await setUp(on, $, PROJECTS, 'git@github.com:someone/other.git')
  const ui = await mount($)
  await ui.press({ key: 'clock-start' })
  expect((await ui.find({ type: 'Button', key: 'pick-new:other' }))?.text).toBe('+ other')
  await ui.press({ key: 'pick-new:other' })
  expect(JSON.parse(files[PROJECTS_FILE] ?? '{}').projects.at(-1)).toEqual({ name: 'other', remotes: ['github.com/someone/other'] })
  expect(JSON.parse(files[CLOCK_FILE] ?? '{}')).toMatchObject({ project: 'other', remote: 'github.com/someone/other' })
  await ui.unmount()
})

test('a repository named as an existing project is refused as /ts add refuses it', async ($, on) => {
  const { files } = await setUp(on, $, PROJECTS, 'git@github.com:someone/anaci.git')
  const ui = await mount($)
  await ui.press({ key: 'clock-start' })
  await ui.press({ key: 'pick-new:anaci' })
  expect(await ui.find({ type: 'Text', text: '"anaci" is already a project' })).toBeDefined()
  expect(CLOCK_FILE in files).toBe(false)
  await ui.unmount()
})

test('picking another project while the clock runs is a switch', async ($, on) => {
  const { files, clock } = await setUp(on, $, PROJECTS)
  const ui = await mount($)
  await ui.press({ key: 'clock-start' })
  // Another session starts the clock while the list is open.
  await ts($, { args: 'anaci' })
  await clock.set(T0 + 5 * MINUTE)
  await ui.press({ key: 'pick:admin' })
  expect(JSON.parse(files[CLOCK_FILE] ?? '{}').project).toBe('admin')
  expect(lines(files[DAY_FILE]).map(line => line.project)).toEqual(['anaci'])
  await ui.unmount()
})

test('a session is edited in place, and the other tools’ lines are kept as they were', async ($, on) => {
  const { files } = await setUp(on, $, { ...PROJECTS, [DAY_FILE]: DAY })
  const ui = await mount($)
  await ui.press({ key: 'open:anaci' })
  await ui.press({ key: `edit:${key(T0 - 50 * MINUTE, T0 - 20 * MINUTE)}` })
  const draftKey = key(T0 - 50 * MINUTE, T0 - 20 * MINUTE)
  await ui.input({ key: `to:${draftKey}`, text: '08:50', kind: 'change' })
  await ui.press({ key: `save:${draftKey}` })
  const rows = (files[DAY_FILE] ?? '').split('\n').filter(Boolean)
  expect(rows).toContain(dev(ANACI, T0 - 90 * MINUTE, T0 - 30 * MINUTE))
  expect(lines(files[DAY_FILE]).filter(line => line.source === 'timesheet').map(line => line.end)).toEqual([
    toLocalIso(T0 - 60 * MINUTE),
    toLocalIso(T0 - 10 * MINUTE),
  ])
  expect(DAY_FILE + '.edit' in files).toBe(false)
  await ui.unmount()
})

test('an edit that overlaps another session is refused and changes nothing', async ($, on) => {
  const { files } = await setUp(on, $, { ...PROJECTS, [DAY_FILE]: DAY })
  const ui = await mount($)
  await ui.press({ key: 'open:anaci' })
  const draftKey = key(T0 - 50 * MINUTE, T0 - 20 * MINUTE)
  await ui.press({ key: `edit:${draftKey}` })
  await ui.input({ key: `from:${draftKey}`, text: '07:30', kind: 'change' })
  await ui.press({ key: `save:${draftKey}` })
  expect((await ui.find({ type: 'Text', text: /overlaps/ }))?.text).toBe('it overlaps the session 07:00–08:00 on anaci')
  expect(files[DAY_FILE]).toBe(DAY)
  await ui.unmount()
})

test('a session is deleted after a confirmation', async ($, on) => {
  const { files } = await setUp(on, $, { ...PROJECTS, [DAY_FILE]: DAY })
  const ui = await mount($)
  await ui.press({ key: 'open:anaci' })
  const target = key(T0 - 120 * MINUTE, T0 - 60 * MINUTE)
  await ui.press({ key: `ask-delete:${target}` })
  expect(lines(files[DAY_FILE]).length).toBe(3)
  await ui.press({ key: `delete:${target}` })
  expect(lines(files[DAY_FILE]).map(line => line.start)).toEqual([toLocalIso(T0 - 90 * MINUTE), toLocalIso(T0 - 50 * MINUTE)])
  await ui.unmount()
})

test('a session missed by the clock is added to a project', async ($, on) => {
  const { files } = await setUp(on, $, { ...PROJECTS, [DAY_FILE]: DAY })
  const ui = await mount($)
  await ui.press({ key: 'open:anaci' })
  await ui.press({ key: 'add:anaci' })
  await ui.input({ key: 'from:new:anaci', text: '06:00', kind: 'change' })
  await ui.input({ key: 'to:new:anaci', text: '06:45', kind: 'submit' })
  expect(lines(files[DAY_FILE]).filter(line => line.source === 'timesheet').map(line => [line.start, line.remote])).toEqual([
    [toLocalIso(T0 - 180 * MINUTE), ANACI],
    [toLocalIso(T0 - 120 * MINUTE), ANACI],
    [toLocalIso(T0 - 50 * MINUTE), ANACI],
  ])
  await ui.unmount()
})

test('an edit is read again when another tool appends meanwhile, and the appended line is kept', async ($, on) => {
  const late = dev(ANACI, T0 - 5 * MINUTE, T0 - MINUTE)
  const { files } = await setUp(on, $, { ...PROJECTS, [DAY_FILE]: DAY }, null, T0, [late + '\n'])
  const ui = await mount($)
  await ui.press({ key: 'open:anaci' })
  await ui.press({ key: `ask-delete:${key(T0 - 120 * MINUTE, T0 - 60 * MINUTE)}` })
  await ui.press({ key: `delete:${key(T0 - 120 * MINUTE, T0 - 60 * MINUTE)}` })
  expect((files[DAY_FILE] ?? '').split('\n')).toContain(late)
  expect(lines(files[DAY_FILE]).length).toBe(3)
  await ui.unmount()
})

test('the previous day is shown without start buttons', async ($, on) => {
  const yesterday = own('admin', T0 - 24 * 60 * MINUTE, T0 - 23 * 60 * MINUTE)
  await setUp(on, $, { ...PROJECTS, '/h/.claude/timelog/2026-12-03.jsonl': yesterday + '\n' })
  const ui = await mount($)
  await ui.press({ key: 'previous' })
  expect((await ui.find({ type: 'Text', text: /Dec 2026/ }))?.text).toBe('Thu 3 Dec 2026')
  expect(await ui.find({ type: 'Text', text: '09:00–10:00' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'start:admin' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'clock-start' })).toBeUndefined()
  await ui.press({ key: 'today' })
  expect((await ui.find({ type: 'Text', text: /^Today/ }))?.text).toBe('Today · Fri 4 Dec 2026')
  await ui.unmount()
})
