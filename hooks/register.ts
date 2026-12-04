import type { EngineInterface, Register } from 'claude-code'

import { readClock } from './clock'
import { runCommand, USAGE } from './command'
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

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({ name: 'ts', description: 'Timesheet: start, switch or stop the project clock', argumentHint: '[<project>|stop|here|add|rm|list] [hh:mm]' })
    await refreshStatus($)
    $.clock.every(REFRESH_MS, () => {
      refreshStatus($).catch(error => $.ui.log(`timesheet: status not refreshed: ${String(error)}`, { to: 'debug' }))
    })

    return result
  })

  on('command.run', { command: 'ts' }, async ($, e) => {
    const text = await runCommand($, e.args)
    await refreshStatus($)

    return { text: text || USAGE }
  })
}
