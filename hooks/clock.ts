import type { EngineInterface } from 'claude-code'

import type { Clock, Project, ProjectList } from '../types'
import { appendLines, buildLines, getDay, getMidnight, getRemoteKey, readDay, SOURCE, toLocalIso } from './timelog'

const DIR = '.claude/timesheet'
// Words of the /ts command: no project may take them.
export const RESERVED = ['stop', 'here', 'add', 'rm', 'list', 'web', 'app', 'help']
const NAME = /^[\w.-]+$/

/** A refused request: the message is shown to the user as it is. */
export class TimesheetError extends Error {}

const projectsPath = (home: string): string => `${home}/${DIR}/projects.json`
const clockPath = (home: string): string => `${home}/${DIR}/clock.json`

async function readJson<T>($: EngineInterface, path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await $.fs.read(path)) as T
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------- projects

export async function loadProjects($: EngineInterface, home: string): Promise<Project[]> {
  const list = await readJson<ProjectList>($, projectsPath(home))

  return Array.isArray(list?.projects)
    ? list.projects.filter(one => typeof one?.name === 'string').map(one => ({ name: one.name, remotes: Array.isArray(one.remotes) ? one.remotes : [] }))
    : []
}

async function saveProjects($: EngineInterface, home: string, projects: Project[]): Promise<void> {
  await $.fs.write(projectsPath(home), JSON.stringify({ projects } satisfies ProjectList, null, 2) + '\n')
}

export const findProject = (projects: Project[], name: string): Project | undefined =>
  projects.find(one => one.name.toLowerCase() === name.toLowerCase())

export const findByRemote = (projects: Project[], remote: string): Project | undefined =>
  projects.find(one => one.remotes.includes(remote))

/** The project named `name`, refused as `/ts <project>` refuses an unknown one. */
export function getProject(projects: Project[], name: string): Project {
  const project = findProject(projects, name)
  if (project) return project
  const names = projects.map(one => one.name).join(', ')
  throw new TimesheetError(`"${name}" is not a project. ${names ? `Projects: ${names}.` : 'Add it with /ts add.'}`)
}

/** The session's origin as a remote key, undefined outside a repository with an origin. */
export async function getSessionRemote($: EngineInterface): Promise<string | undefined> {
  const repo = await $.session.repo()

  return repo?.remote ? getRemoteKey(repo.remote) : undefined
}

/** The project of the session's repository, as `/ts here` picks it. */
export async function getHereProject($: EngineInterface, projects: Project[]): Promise<Project> {
  const remote = await getSessionRemote($)
  if (!remote) throw new TimesheetError('this session is not in a repository with an origin')
  const project = findByRemote(projects, remote)
  if (!project) throw new TimesheetError(`${remote} is in no project: /ts add <name> here`)

  return project
}

export async function addProject($: EngineInterface, home: string, name: string, remotes: string[]): Promise<Project> {
  if (!NAME.test(name)) throw new TimesheetError(`"${name}": a project name is letters, digits, "-", "_" or "."`)
  if (RESERVED.includes(name.toLowerCase())) throw new TimesheetError(`"${name}" is a word of /ts: pick another name`)
  const projects = await loadProjects($, home)
  if (findProject(projects, name)) throw new TimesheetError(`"${name}" is already a project`)
  for (const remote of remotes) {
    const owner = findByRemote(projects, remote)
    if (owner) throw new TimesheetError(`${remote} already belongs to "${owner.name}"`)
  }
  const project = { name, remotes: [...new Set(remotes)] }
  await saveProjects($, home, [...projects, project])

  return project
}

export async function removeProject($: EngineInterface, home: string, name: string): Promise<Project> {
  const projects = await loadProjects($, home)
  const project = findProject(projects, name)
  if (!project) throw new TimesheetError(`"${name}" is not a project`)
  if ((await readClock($, home))?.project === project.name) throw new TimesheetError(`the clock runs on "${project.name}": stop it first`)
  await saveProjects($, home, projects.filter(one => one !== project))

  return project
}

// ---------------------------------------------------------------- the clock

export async function readClock($: EngineInterface, home: string): Promise<Clock | undefined> {
  const clock = await readJson<Clock>($, clockPath(home))

  return clock && typeof clock.start === 'string' && typeof clock.project === 'string' && Number.isFinite(Date.parse(clock.start))
    ? clock
    : undefined
}

/** The end of the latest clock line of the day of `at`, so a session given a past start never overlaps one already logged. */
async function getLastEnd($: EngineInterface, home: string, at: number): Promise<number> {
  const lines = await readDay($, home, getDay(at))

  return Math.max(getMidnight(at), ...lines.filter(line => line.source === SOURCE).map(line => line.to))
}

/** Stops the running clock at `at` and appends its time to the log; returns the stopped clock and its minutes. */
export async function stopClock($: EngineInterface, home: string, at: number, now: number): Promise<{ clock: Clock; seconds: number }> {
  const clock = await readClock($, home)
  if (!clock) throw new TimesheetError('the clock is not running')
  const start = Date.parse(clock.start)
  if (at > now) throw new TimesheetError(`${toLocalIso(at).slice(11, 16)} is in the future`)
  if (at < start) throw new TimesheetError(`the session on "${clock.project}" started at ${toLocalIso(start).slice(11, 16)}`)
  await appendLines($, home, buildLines(start, at, clock.project, clock.remote))
  // No `$.fs.remove` in every engine: the clock file goes the way the day files are written.
  const { exitCode, stderr } = await $.process.run(['rm', '-f', clockPath(home)])
  if (exitCode !== 0) throw new Error(`clock not stopped: ${stderr.trim()}`)

  return { clock, seconds: (at - start) / 1000 }
}

/**
 * Starts the clock on `project` at `at`, stopping the running one there first (a switch); a new session on a project
 * already worked on today resumes its activity. `sessionRemote` is the session's origin: the line carries it when it
 * is one of the project's remotes, else the project's first one.
 */
export async function startClock(
  $: EngineInterface,
  home: string,
  project: Project,
  at: number,
  now: number,
  sessionRemote?: string,
): Promise<{ clock: Clock; stopped?: { clock: Clock; seconds: number } }> {
  const running = await readClock($, home)
  if (running?.project === project.name) throw new TimesheetError(`the clock already runs on "${project.name}"`)
  if (at > now) throw new TimesheetError(`${toLocalIso(at).slice(11, 16)} is in the future`)
  if (!running && at < now) {
    const lastEnd = await getLastEnd($, home, at)
    if (at < lastEnd) throw new TimesheetError(`a session is already logged until ${toLocalIso(lastEnd).slice(11, 16)}`)
  }
  const stopped = running ? await stopClock($, home, at, now) : undefined
  const remote = sessionRemote && project.remotes.includes(sessionRemote) ? sessionRemote : (project.remotes[0] ?? null)
  const clock: Clock = { start: toLocalIso(at), project: project.name, remote }
  await $.fs.write(clockPath(home), JSON.stringify(clock) + '\n')

  return { clock, stopped }
}
