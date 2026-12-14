import { mock } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { getUtf8Length } from '../hooks/edit'

export type Engine = Parameters<TestBody>[0]
export type On = Parameters<TestBody>[1]

export const MINUTE = 60 * 1000
// 4 December 2026, 09:00 local time.
export const T0 = new Date(2026, 11, 4, 9, 0).getTime()
export const DAY_FILE = '/h/.claude/timelog/2026-12-04.jsonl'
export const CLOCK_FILE = '/h/.claude/timesheet/clock.json'
export const PROJECTS_FILE = '/h/.claude/timesheet/projects.json'
export const ANACI = 'hub.genro.com/anaci/anaci'

/** A session in a checkout whose origin is `remote`, over an in-memory home `/h`; returns the files and the status line. */
export async function setUp(on: On, $: Engine, initial: Record<string, string> = {}, remote: string | null = null, now = T0, grow: string[] = []) {
  // A copy: a shared constant passed in (PROJECTS) must not carry one test's files into the next.
  const files = { ...initial }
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
  // The day files are appended with `sh … cat >>`, the clock removed with `rm -f`, an edited day moved over its file
  // with `sh … mv` while its size is the one read (`grow` appends to it first, as another tool would).
  on('process.run', (_, e) => {
    const done = (exitCode: number) => ({ value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    const path = e.argv.at(-1) ?? ''
    if (e.argv[0] === 'rm') {
      delete files[path]
      return done(0)
    }
    if (e.argv[2]?.includes('mv')) {
      const [day = '', size = '', temp = ''] = e.argv.slice(4)
      const grown = grow.shift()
      if (grown) files[day] = (files[day] ?? '') + grown
      if (String(getUtf8Length(files[day] ?? '')) !== size) return done(1)
      files[day] = files[temp] ?? ''
      delete files[temp]
      return done(0)
    }
    files[path] = (files[path] ?? '') + (e.init?.stdin ?? '')
    return done(0)
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/h', surface: 'desktop', isInteractive: true })

  return { files, status, clock }
}

export const ts = ($: Engine, { args }: { args: string }) =>
  $.command.run({ command: 'ts', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
export const projects = (...list: { name: string; remotes: string[] }[]) => ({ [PROJECTS_FILE]: JSON.stringify({ projects: list }) })
export const lines = (text: string | undefined) => (text ?? '').split('\n').filter(Boolean).map(row => JSON.parse(row) as Record<string, unknown>)

