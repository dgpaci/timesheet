import type { EngineInterface } from 'claude-code'

import { TimesheetError } from './clock'

// Where the Claude desktop app puts an artifact installed as an app, under the home folder: the bundle is named after
// the page's <title>.
export const APP_BUNDLE = 'Applications/Claude Apps/Timesheet.app'
// The user's own copy of the desktop app, written by the ts-app skill: `{ slug, url }`.
export const APP_LINK = '.claude/timesheet/app.json'

/** Opens the desktop app when installed; otherwise refuses, saying how to install it or how to publish it first. */
export async function openApp($: EngineInterface): Promise<string> {
  const home = (await $.env.get('HOME')) ?? ''
  const bundle = `${home}/${APP_BUNDLE}`
  if (await $.fs.exists(bundle)) {
    const { exitCode, stderr } = await $.process.run(['open', bundle])
    if (exitCode !== 0) throw new TimesheetError(`the Timesheet app did not open: ${stderr.trim()}`)
    return 'Opened the Timesheet app.'
  }
  const url = await readAppUrl($, home)
  if (url) throw new TimesheetError(`the Timesheet app is not installed: open ${url} in the Claude desktop app and choose Install as app`)
  throw new TimesheetError('no Timesheet app yet: run /timesheet:ts-app to publish your copy, then install it from the Claude desktop app')
}

async function readAppUrl($: EngineInterface, home: string): Promise<string | undefined> {
  try {
    const { url } = JSON.parse(await $.fs.read(`${home}/${APP_LINK}`)) as { url?: unknown }
    return typeof url === 'string' && url.startsWith('https://claude.ai/') ? url : undefined
  } catch {
    return undefined
  }
}
