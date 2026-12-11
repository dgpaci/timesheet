import type { EngineInterface, Register } from 'claude-code'

import { openApp } from './app'
import { readClock } from './clock'
import { runCommand, USAGE } from './command'
import { loadSnapshot, PANE, renderPane, TITLE } from './pane'
import { openReport, refreshReport } from './report'
import { getOwnTotals, getStatusText } from './summary'
import { getDay, readDay } from './timelog'

// Every session re-reads the clock this often, so a switch made in one shows in all of them.
export const REFRESH_MS = 30 * 1000

/** Sets the status line from the clock file: the running project and its time, or nothing when stopped. */
export async function refreshStatus($: EngineInterface): Promise<void> {
  const home = (await $.env.get('HOME')) ?? ''
  const clock = await readClock($, home)
  if (!clock) return $.ui.status(undefined)
  const now = await $.clock.now()
  const today = getOwnTotals(await readDay($, home, getDay(now)), clock, now).get(clock.project) ?? 0
  $.ui.status(getStatusText(clock, today, now))
}

/** The status line and the pane, read again from the files. */
async function refresh($: EngineInterface): Promise<void> {
  await refreshStatus($)
  await loadSnapshot($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({ name: 'ts', description: 'Timesheet: start, switch or stop the project clock', argumentHint: '[<project>|stop|here|add|rm|list|web|app] [hh:mm]' })
    await refresh($)
    void $.ui.open({ id: PANE, title: TITLE })
    $.clock.every(REFRESH_MS, () => {
      refresh($).catch(error => $.ui.log(`timesheet: not refreshed: ${String(error)}`, { to: 'debug' }))
      refreshReport($).catch(error => $.ui.log(`timesheet: report not written: ${String(error)}`, { to: 'debug' }))
    })

    return result
  })

  on('command.run', { command: 'ts' }, async ($, e) => {
    const text = await runCommand($, e.args)
    await refresh($)
    if (e.args.trim() === '') await $.ui.open({ id: PANE, title: TITLE })

    return { text: text || USAGE }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e) => renderPane($, e, () => refreshStatus($), () => openReport($), () => openApp($).then(() => undefined)))
}
