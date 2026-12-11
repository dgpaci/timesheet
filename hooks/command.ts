import type { EngineInterface } from 'claude-code'

import type { Project } from '../types'
import { openApp } from './app'
import { addProject, findByRemote, findProject, loadProjects, readClock, removeProject, startClock, stopClock, TimesheetError } from './clock'
import { openReport } from './report'
import { formatDuration, getSummaryText } from './summary'
import { getDay, getRemoteKey, readDay } from './timelog'

export const USAGE = [
  '/ts — today and the running session',
  '/ts <project> [hh:mm] — start, or switch to the project',
  "/ts here [hh:mm] — the same, on this repository's project",
  '/ts stop [hh:mm] — stop the clock',
  '/ts web — the report in the browser: day, week, month',
  '/ts app — the Timesheet desktop app (install it with /timesheet:ts-app)',
  '/ts add <name> [<remote>|here ...] · /ts rm <name> · /ts list — the projects',
].join('\n')

/** `hh:mm` as that time of the day of `now`, in ms; undefined when absent. */
export function parseTime(text: string | undefined, now: number): number | undefined {
  if (text === undefined) return undefined
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(text)
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw new TimesheetError(`"${text}": write the time as hh:mm`)
  const at = new Date(now)
  at.setHours(Number(match[1]), Number(match[2]), 0, 0)

  return at.getTime()
}

async function getSessionRemote($: EngineInterface): Promise<string | undefined> {
  const repo = await $.session.repo()

  return repo?.remote ? getRemoteKey(repo.remote) : undefined
}

async function start($: EngineInterface, home: string, project: Project, time: string | undefined, now: number): Promise<string> {
  const at = parseTime(time, now) ?? now
  const { clock, stopped } = await startClock($, home, project, at, now, await getSessionRemote($))
  const was = stopped ? `Stopped ${stopped.clock.project} (${formatDuration(stopped.seconds)}). ` : ''

  return `${was}Started ${clock.project} at ${clock.start.slice(11, 16)}.`
}

async function getHereProject($: EngineInterface, projects: Project[]): Promise<Project> {
  const remote = await getSessionRemote($)
  if (!remote) throw new TimesheetError('this session is not in a repository with an origin')
  const project = findByRemote(projects, remote)
  if (!project) throw new TimesheetError(`${remote} is in no project: /ts add <name> here`)

  return project
}

async function resolveRemotes($: EngineInterface, words: string[]): Promise<string[]> {
  const remotes: string[] = []
  for (const word of words) {
    const remote = word === 'here' ? await getSessionRemote($) : getRemoteKey(word)
    if (!remote) throw new TimesheetError(word === 'here' ? 'this session is not in a repository with an origin' : `"${word}" is not a remote`)
    remotes.push(remote)
  }

  return remotes
}

/** Runs `/ts <args>`: the text to show, an error's message included. */
export async function runCommand($: EngineInterface, args: string): Promise<string> {
  const home = (await $.env.get('HOME')) ?? ''
  const now = await $.clock.now()
  const [word = '', ...rest] = args.trim().split(/\s+/).filter(Boolean)
  try {
    const projects = await loadProjects($, home)
    switch (word.toLowerCase()) {
      case '': {
        const lines = await readDay($, home, getDay(now))
        return getSummaryText(lines, projects, await readClock($, home), now)
      }
      case 'help':
        return USAGE
      case 'stop': {
        const { clock, seconds } = await stopClock($, home, parseTime(rest[0], now) ?? now, now)
        return `Stopped ${clock.project} (${formatDuration(seconds)}).`
      }
      case 'web':
        await openReport($)
        return 'Opened the timesheet report in the browser.'
      case 'app':
        return await openApp($)
      case 'here':
        return await start($, home, await getHereProject($, projects), rest[0], now)
      case 'add': {
        const [name, ...remotes] = rest
        if (!name) throw new TimesheetError('/ts add <name> [<remote>|here ...]')
        const project = await addProject($, home, name, await resolveRemotes($, remotes))
        return `Added ${project.name}${project.remotes.length ? ` (${project.remotes.join(', ')})` : ''}.`
      }
      case 'rm': {
        if (!rest[0]) throw new TimesheetError('/ts rm <name>')
        return `Removed ${(await removeProject($, home, rest[0])).name}; its logged time stays.`
      }
      case 'list':
        return projects.length
          ? projects.map(one => `${one.name}${one.remotes.length ? ` — ${one.remotes.join(', ')}` : ''}`).join('\n')
          : 'No projects yet: /ts add <name> [<remote>|here ...]'
      default: {
        const project = findProject(projects, word)
        if (!project) {
          const names = projects.map(one => one.name).join(', ')
          throw new TimesheetError(`"${word}" is not a project. ${names ? `Projects: ${names}.` : 'Add it with /ts add.'}`)
        }
        return await start($, home, project, rest[0], now)
      }
    }
  } catch (error) {
    if (error instanceof TimesheetError) return error.message
    throw error
  }
}
