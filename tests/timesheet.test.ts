import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { REFRESH_MS } from '../hooks/register'
import { getRemoteKey, parseDay, splitByDay, toLocalIso } from '../hooks/timelog'

const MINUTE = 60 * 1000
// 4 December 2026, 09:00 local time.
const T0 = new Date(2026, 11, 4, 9, 0).getTime()
const DAY_FILE = '/h/.claude/timelog/2026-12-04.jsonl'
const CLOCK_FILE = '/h/.claude/timesheet/clock.json'
const PROJECTS_FILE = '/h/.claude/timesheet/projects.json'
const ANACI = 'hub.genro.com/anaci/anaci'

/** A session in a checkout whose origin is `remote`, over an in-memory home `/h`; returns the files and the status line. */
async function setUp(on: Parameters<TestBody>[1], $: Parameters<TestBody>[0], files: Record<string, string> = {}, remote: string | null = null, now = T0) {
  const status: (string | undefined)[] = []
  const clock = mock.clock(on, { now })
  on('env.get', () => ({ value: '/h' }))
  on('session.repo', () => ({ value: remote === null ? null : { root: '/h/src/anaci', remote, internal: false, name: null } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', (_, e) => {
    status.push(e.text)
    return { value: undefined }
  })
  // A missing file reads as empty, as the mod reads a missing one.
  on('fs.read', (_, e) => ({ value: files[e.path] ?? '' }))
  on('fs.write', (_, e) => {
    files[e.path] = e.text
    return { value: undefined }
  })
  // The day files are appended with `sh … cat >>`, the clock removed with `rm -f`.
  on('process.run', (_, e) => {
    const path = e.argv.at(-1) ?? ''
    if (e.argv[0] === 'rm') delete files[path]
    else files[path] = (files[path] ?? '') + (e.init?.stdin ?? '')
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/h', surface: 'desktop', isInteractive: true })

  return { files, status, clock }
}

const ts = ($: Parameters<TestBody>[0], { args }: { args: string }) =>
  $.command.run({ command: 'ts', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
const projects = (...list: { name: string; remotes: string[] }[]) => ({ [PROJECTS_FILE]: JSON.stringify({ projects: list }) })
const lines = (text: string | undefined) => (text ?? '').split('\n').filter(Boolean).map(row => JSON.parse(row) as Record<string, unknown>)

test('remote URLs and keys normalize to host/owner/repo', async () => {
  expect(getRemoteKey('git@hub.genro.com:anaci/anaci.git')).toBe(ANACI)
  expect(getRemoteKey('https://GitHub.com/dgpaci/p2kit')).toBe('github.com/dgpaci/p2kit')
  expect(getRemoteKey('ssh://git@hub.genro.com:2222/anaci/anaci.git')).toBe(ANACI)
  expect(getRemoteKey(ANACI)).toBe(ANACI)
  expect(getRemoteKey('anaci')).toBe(undefined)
})

test('an interval across local midnight is split between the two days', async () => {
  const late = new Date(2026, 11, 4, 23, 50).getTime()
  const midnight = new Date(2026, 11, 5, 0, 0).getTime()
  expect(splitByDay(late, late + 20 * MINUTE)).toEqual([[late, midnight], [midnight, late + 20 * MINUTE]])
})

test('a broken or empty line is skipped when a day is read', async () => {
  const good = { start: toLocalIso(T0), end: toLocalIso(T0 + MINUTE), remote: null, ref: null, kind: 'desk', source: 'timesheet' }
  const read = parseDay([JSON.stringify(good), '{bad', JSON.stringify({ ...good, end: good.start }), ''].join('\n'))
  expect(read.length).toBe(1)
})

test('projects are added, listed and removed', async ($, on) => {
  const { files } = await setUp(on, $, {}, 'git@hub.genro.com:anaci/anaci.git')
  expect((await ts($, { args: 'add anaci here' })).text).toBe(`Added anaci (${ANACI}).`)
  expect((await ts($, { args: 'add admin' })).text).toBe('Added admin.')
  expect((await ts($, { args: 'add Admin' })).text).toBe('"Admin" is already a project')
  expect((await ts($, { args: 'add stop' })).text).toBe('"stop" is a word of /ts: pick another name')
  expect((await ts($, { args: `add other ${ANACI}` })).text).toBe(`${ANACI} already belongs to "anaci"`)
  expect((await ts($, { args: 'list' })).text).toBe(`anaci — ${ANACI}\nadmin`)
  expect((await ts($, { args: 'rm admin' })).text).toBe('Removed admin; its logged time stays.')
  expect(JSON.parse(files[PROJECTS_FILE] ?? '')).toEqual({ projects: [{ name: 'anaci', remotes: [ANACI] }] })
})

test('start, switch and stop write the clock lines in the time log format', async ($, on) => {
  const { files, status, clock } = await setUp(on, $, projects({ name: 'anaci', remotes: [ANACI] }, { name: 'admin', remotes: [] }))
  expect((await ts($, { args: 'anaci' })).text).toBe('Started anaci at 09:00.')
  expect(status.at(-1)).toBe('⏱ anaci 0:00 · today 0:00')
  await clock.set(T0 + 45 * MINUTE)
  expect((await ts($, { args: 'admin 09:30' })).text).toBe('Stopped anaci (0:30). Started admin at 09:30.')
  expect((await ts($, { args: 'stop' })).text).toBe('Stopped admin (0:15).')
  expect(status.at(-1)).toBe(undefined)
  expect(CLOCK_FILE in files).toBe(false)
  expect(lines(files[DAY_FILE])).toEqual([
    { start: toLocalIso(T0), end: toLocalIso(T0 + 30 * MINUTE), remote: ANACI, ref: null, kind: 'desk', source: 'timesheet', project: 'anaci' },
    { start: toLocalIso(T0 + 30 * MINUTE), end: toLocalIso(T0 + 45 * MINUTE), remote: null, ref: null, kind: 'desk', source: 'timesheet', project: 'admin' },
  ])
})

test('resuming a project adds a session, and today counts both', async ($, on) => {
  const { status, clock } = await setUp(on, $, projects({ name: 'anaci', remotes: [ANACI] }, { name: 'admin', remotes: [] }))
  await ts($, { args: 'anaci' })
  await clock.set(T0 + 20 * MINUTE)
  await ts($, { args: 'admin' })
  await clock.set(T0 + 30 * MINUTE)
  await ts($, { args: 'anaci' })
  await clock.set(T0 + 40 * MINUTE)
  await ts($, { args: 'list' })
  expect(status.at(-1)).toBe('⏱ anaci 0:10 · today 0:30')
})

test('a session under a minute is a slip: nothing is written', async ($, on) => {
  const { files, clock } = await setUp(on, $, projects({ name: 'admin', remotes: [] }))
  await ts($, { args: 'admin' })
  await clock.set(T0 + 30 * 1000)
  await ts($, { args: 'stop' })
  expect(DAY_FILE in files).toBe(false)
})

test('a session across midnight is cut into both day files', async ($, on) => {
  const late = new Date(2026, 11, 4, 23, 30).getTime()
  const { files, clock } = await setUp(on, $, projects({ name: 'admin', remotes: [] }), null, late)
  await ts($, { args: 'admin' })
  await clock.set(late + 60 * MINUTE)
  await ts($, { args: 'stop' })
  expect(lines(files[DAY_FILE]).map(line => line.end)).toEqual([toLocalIso(new Date(2026, 11, 5).getTime())])
  expect(lines(files['/h/.claude/timelog/2026-12-05.jsonl']).map(line => line.end)).toEqual([toLocalIso(late + 60 * MINUTE)])
})

test('wrong requests are refused with a message and change nothing', async ($, on) => {
  const day = JSON.stringify({ start: toLocalIso(T0 - 60 * MINUTE), end: toLocalIso(T0 - 10 * MINUTE), remote: null, ref: null, kind: 'desk', source: 'timesheet', project: 'admin' })
  const { files } = await setUp(on, $, { ...projects({ name: 'admin', remotes: [] }), [DAY_FILE]: day + '\n' })
  const run = async (args: string) => (await ts($, { args })).text
  expect(await run('nope')).toBe('"nope" is not a project. Projects: admin.')
  expect(await run('stop')).toBe('the clock is not running')
  expect(await run('admin 9:30')).toBe('09:30 is in the future')
  expect(await run('admin 8:30')).toBe('a session is already logged until 08:50')
  expect(await run('admin 25:00')).toBe('"25:00": write the time as hh:mm')
  expect(await run('here')).toBe('this session is not in a repository with an origin')
  expect(await run('admin 8:55')).toBe('Started admin at 08:55.')
  expect(await run('stop 8:50')).toBe('the session on "admin" started at 08:55')
  expect(await run('admin')).toBe('the clock already runs on "admin"')
  expect(lines(files[DAY_FILE]).length).toBe(1)
})

test('here starts the project of the session repository, and its line carries that remote', async ($, on) => {
  const mirror = 'github.com/acme/anaci'
  const { files, clock } = await setUp(on, $, projects({ name: 'anaci', remotes: [ANACI, mirror] }), 'https://github.com/acme/anaci.git')
  expect((await ts($, { args: 'here' })).text).toBe('Started anaci at 09:00.')
  await clock.set(T0 + 5 * MINUTE)
  await ts($, { args: 'stop' })
  expect(lines(files[DAY_FILE])[0]?.remote).toBe(mirror)
})

test('the summary shows own time and the development time forge-desk logged', async ($, on) => {
  const dev = (remote: string, from: number, to: number) =>
    JSON.stringify({ start: toLocalIso(from), end: toLocalIso(to), remote, ref: null, kind: 'dev', source: 'forge-desk' })
  const day = [dev(ANACI, T0 - 60 * MINUTE, T0 - 30 * MINUTE), dev('github.com/dgpaci/p2kit', T0 - 60 * MINUTE, T0 - 50 * MINUTE)].join('\n')
  const { clock } = await setUp(on, $, { ...projects({ name: 'anaci', remotes: [ANACI] }), [DAY_FILE]: day + '\n' })
  await ts($, { args: 'anaci' })
  await clock.set(T0 + 75 * MINUTE)
  expect((await ts($, { args: '' })).text).toBe(
    'Running: anaci since 09:00 (1:15)\nToday: anaci 1:15\nDev (Claude sessions): anaci 0:30 · p2kit 0:10',
  )
})

test('a clock started in another session reaches the status line at the next refresh', async ($, on) => {
  const { files, status, clock } = await setUp(on, $, projects({ name: 'admin', remotes: [] }))
  expect(status.at(-1)).toBe(undefined)
  files[CLOCK_FILE] = JSON.stringify({ start: toLocalIso(T0), project: 'admin', remote: null })
  await clock.advance(REFRESH_MS)
  expect(status.at(-1)).toBe('⏱ admin 0:00 · today 0:00')
  await clock.set(T0 + 11 * 60 * MINUTE)
  expect(status.at(-1)).toBe('⏱ admin 11:00 ⚠ · today 11:00')
})
