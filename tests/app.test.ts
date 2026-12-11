import { expect, mock, test } from 'claude-code/testing'

import type { Engine, On } from './helpers'
import { T0, ts } from './helpers'

const BUNDLE = '/h/Applications/Claude Apps/Timesheet.app'
const LINK = '/h/.claude/timesheet/app.json'
const URL = 'https://claude.ai/artifact/abc'

/** A session over an in-memory home `/h`; `open` fails while `isOpenBroken`. Returns the files and the commands run. */
async function setUpApp(on: On, $: Engine, files: Record<string, string>) {
  const runs: string[][] = []
  const state = { isOpenBroken: false }
  mock.clock(on, { now: T0 })
  on('env.get', () => ({ value: '/h' }))
  on('session.repo', () => ({ value: null }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.exists', (_, e) => ({ value: e.path in files }))
  // A missing file reads as empty, as the mod reads a missing one.
  on('fs.read', (_, e) => ({ value: files[e.path] ?? '' }))
  on('process.run', (_, e) => {
    runs.push(e.argv)
    const exitCode = e.argv[0] === 'open' && state.isOpenBroken ? 1 : 0
    return { value: { exitCode, stdout: '', stderr: exitCode ? 'no app' : '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/h', surface: 'desktop', isInteractive: true })

  return { runs, state }
}

test('/ts app opens the installed app', async ($, on) => {
  const { runs } = await setUpApp(on, $, { [BUNDLE]: '' })
  expect((await ts($, { args: 'app' })).text).toBe('Opened the Timesheet app.')
  expect(runs.at(-1)).toEqual(['open', BUNDLE])
})

test('/ts app says so when the app does not open', async ($, on) => {
  const { state } = await setUpApp(on, $, { [BUNDLE]: '' })
  state.isOpenBroken = true
  expect((await ts($, { args: 'app' })).text).toBe('the Timesheet app did not open: no app')
})

test('/ts app, published but not installed, gives the link to install it', async ($, on) => {
  const { runs } = await setUpApp(on, $, { [LINK]: JSON.stringify({ slug: 'abc', url: URL }) })
  expect((await ts($, { args: 'app' })).text).toBe(`the Timesheet app is not installed: open ${URL} in the Claude desktop app and choose Install as app`)
  expect(runs.some(argv => argv[0] === 'open')).toBe(false)
})

test('/ts app with no copy published points at the skill; a link off claude.ai is not trusted', async ($, on) => {
  await setUpApp(on, $, { [LINK]: JSON.stringify({ slug: 'abc', url: 'https://example.com/x' }) })
  expect((await ts($, { args: 'app' })).text).toBe('no Timesheet app yet: run /timesheet:ts-app to publish your copy, then install it from the Claude desktop app')
})

test('app is a word of /ts: no project may take it', async ($, on) => {
  await setUpApp(on, $, {})
  expect((await ts($, { args: 'add app' })).text).toBe('"app" is a word of /ts: pick another name')
})
