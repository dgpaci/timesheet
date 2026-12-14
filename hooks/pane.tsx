import { atom, read, update } from 'claude-code'
import type { EngineInterface, RenderInput } from 'claude-code'

import type { Clock, DaySnapshot, SessionDraft, TimelogLine } from '../types'
import { addProject, findByRemote, findProject, getProject, getSessionRemote, loadProjects, readClock, startClock, stopClock, TimesheetError } from './clock'
import { addSession, deleteSession, editSession, getLineKey, parseDayTime } from './edit'
import { formatDuration } from './summary'
import { DEV_SOURCE, getCoveredSeconds, getDay, getMidnight, readDay, SOURCE } from './timelog'

export const PANE = 'timesheet'
export const TITLE = 'Timesheet'

const day = atom({ plugin: 'timesheet', key: 'day' } as const, '', { shape: 'day-1' })
const snapshot = atom({ plugin: 'timesheet', key: 'snapshot' } as const, null, { shape: 'snapshot-1' })
const open = atom({ plugin: 'timesheet', key: 'open' } as const, '', { shape: 'open-1' })
const draft = atom({ plugin: 'timesheet', key: 'draft' } as const, null, { shape: 'draft-1' })
const notice = atom({ plugin: 'timesheet', key: 'notice' } as const, '', { shape: 'notice-1' })
const picking = atom({ plugin: 'timesheet', key: 'picking' } as const, false, { shape: 'picking-1' })

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

async function getHome($: EngineInterface): Promise<string> {
  return (await $.env.get('HOME')) ?? ''
}
const hhmm = (iso: string): string => iso.slice(11, 16)

/** `yyyy-mm-dd` moved by `days`, in local time. */
export function shiftDay(value: string, days: number): string {
  const at = new Date(`${value}T12:00:00`)
  at.setDate(at.getDate() + days)

  return getDay(at.getTime())
}

/** `Fri 4 Dec 2026`. */
export function formatDay(value: string): string {
  const at = new Date(`${value}T12:00:00`)

  return `${WEEKDAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]} ${at.getFullYear()}`
}

/** One session of a card: a clock line, or the running session (`isRunning`, its end the snapshot's time). */
export type CardSession = { key: string; start: string; end: string; seconds: number; isRunning: boolean }

/** One project's activity on the day: its sessions, its own and development time. */
export type Card = { project: string; sessions: CardSession[]; ownSeconds: number; devSeconds: number; isRunning: boolean }

/** The running clock's piece of the shown day; none on any other day than the snapshot's own. */
function getRunningSession(view: DaySnapshot): CardSession | undefined {
  const clock = view.clock
  if (!clock || view.day !== getDay(view.takenAt)) return undefined
  const from = Math.max(Date.parse(clock.start), getMidnight(view.takenAt))

  return { key: 'running', start: clock.start, end: '', seconds: Math.max(0, view.takenAt - from) / 1000, isRunning: true }
}

/** The day's cards, in the order work started on them: the clock's lines, the running session, the dev time beside. */
export function getCards(view: DaySnapshot): Card[] {
  const cards = new Map<string, Card>()
  const card = (project: string): Card => {
    const found = cards.get(project) ?? { project, sessions: [], ownSeconds: 0, devSeconds: 0, isRunning: false }
    cards.set(project, found)
    return found
  }
  const seconds = (line: TimelogLine): number => (Date.parse(line.end) - Date.parse(line.start)) / 1000
  // A project's overlapping development sessions count once (docs/timelog.md).
  const dev = new Map<Card, [number, number][]>()
  const lines = [...view.lines].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  for (const line of lines) {
    if (line.source === SOURCE && line.project) {
      const target = card(line.project)
      target.sessions.push({ key: getLineKey(line), start: line.start, end: line.end, seconds: seconds(line), isRunning: false })
      target.ownSeconds += seconds(line)
    } else if (line.source === DEV_SOURCE && line.remote) {
      const target = card(findByRemote(view.projects, line.remote)?.name ?? line.remote.split('/').at(-1) ?? line.remote)
      dev.set(target, [...(dev.get(target) ?? []), [Date.parse(line.start), Date.parse(line.end)]])
    }
  }
  for (const [target, intervals] of dev) target.devSeconds = getCoveredSeconds(intervals)
  const running = getRunningSession(view)
  if (running && view.clock) {
    const target = card(view.clock.project)
    target.sessions.push(running)
    target.ownSeconds += running.seconds
    target.isRunning = true
  }

  return [...cards.values()]
}

/** Reads the shown day, the clock and the projects into the snapshot the pane draws. */
export async function loadSnapshot($: EngineInterface): Promise<void> {
  const home = await getHome($)
  const now = await $.clock.now()
  const shown = (await read($, day)) || getDay(now)
  const lines = (await readDay($, home, shown))
    .filter(line => line.source === SOURCE || line.source === DEV_SOURCE)
    .map(({ from: _from, to: _to, ...line }) => line)
  const view: DaySnapshot = { day: shown, takenAt: now, clock: (await readClock($, home)) ?? null, projects: await loadProjects($, home), lines }
  await update($, snapshot, () => view)
}

/** Runs a pane action: a refusal becomes the notice, and the snapshot is read again either way. */
async function act($: EngineInterface, action: (home: string, now: number) => Promise<void>, after?: () => Promise<void>): Promise<void> {
  try {
    await action(await getHome($), await $.clock.now())
    await update($, notice, () => '')
  } catch (error) {
    if (!(error instanceof TimesheetError)) throw error
    await update($, notice, () => error.message)
  }
  await after?.()
  await loadSnapshot($)
}

/** Starts the clock now on the project named `name`, as `/ts <project>` does. */
export async function startProject($: EngineInterface, name: string, onChange: () => Promise<void>): Promise<void> {
  await update($, picking, () => false)
  await act($, async (home, now) => {
    const project = getProject(await loadProjects($, home), name)
    await startClock($, home, project, now, now, await getSessionRemote($))
  }, onChange)
}

/** Adds the session's repository as the project `name`, as `/ts add <name> here` does, and starts the clock on it. */
export async function startNewProject($: EngineInterface, name: string, remote: string, onChange: () => Promise<void>): Promise<void> {
  await update($, picking, () => false)
  await act($, async (home, now) => {
    const project = await addProject($, home, name, [remote])
    await startClock($, home, project, now, now, remote)
  }, onChange)
}

export async function stopRunning($: EngineInterface, onChange: () => Promise<void>): Promise<void> {
  await act($, async (home, now) => void (await stopClock($, home, now, now)), onChange)
}

/** Saves the draft: a session's new times, or a session added to a project. */
export async function saveDraft($: EngineInterface, onChange: () => Promise<void>): Promise<void> {
  const current = await read($, draft)
  const view = await read($, snapshot)
  if (!current || !view) return
  try {
    const home = await getHome($)
    const now = await $.clock.now()
    const from = parseDayTime(view.day, current.from)
    const to = parseDayTime(view.day, current.to)
    const clock: Clock | null = (await readClock($, home)) ?? null
    if (current.key.startsWith('new:')) {
      const project = findProject(await loadProjects($, home), current.key.slice(4))
      if (!project) throw new TimesheetError(`"${current.key.slice(4)}" is not a project: /ts add it first`)
      await addSession($, home, view.day, project.name, project.remotes[0] ?? null, from, to, clock, now)
    } else {
      await editSession($, home, view.day, current.key, from, to, clock, now)
    }
    await update($, draft, () => null)
  } catch (error) {
    if (!(error instanceof TimesheetError)) throw error
    await update($, draft, now => (now ? { ...now, error: error.message } : now))
  }
  await onChange()
  await loadSnapshot($)
}

async function removeSession($: EngineInterface, key: string, onChange: () => Promise<void>): Promise<void> {
  const view = await read($, snapshot)
  if (!view) return
  await act($, home => deleteSession($, home, view.day, key), async () => {
    await update($, draft, () => null)
    await onChange()
  })
}

async function showDay($: EngineInterface, value: string): Promise<void> {
  await update($, day, () => value)
  await update($, draft, () => null)
  await loadSnapshot($)
}

/** Draws the pane: the day's header, one card per project, the projects to start. */
export async function renderPane(
  $: EngineInterface,
  e: RenderInput<'Pane'>,
  onChange: () => Promise<void>,
  onOpenReport: () => Promise<void>,
  onOpenApp: () => Promise<void>,
): Promise<JSX.Element> {
  const elements = $.ui.resolve(e)
  const { Box, Text, Button } = elements
  const view = await read($, snapshot)
  if (!view) return <Text dimColor>Reading the time log…</Text>
  const now = await $.clock.now()
  const today = getDay(now)
  const isToday = view.day === today
  const cards = getCards(view)
  const openProject = await read($, open)
  const editing = await read($, draft)
  const message = await read($, notice)
  const isPicking = await read($, picking)
  // The session's repository when it is in no project yet: the picker offers to add it under its own name.
  const sessionRemote = isPicking ? await getSessionRemote($) : undefined
  const newRemote = sessionRemote && !findByRemote(view.projects, sessionRemote) ? sessionRemote : undefined
  const newName = newRemote?.split('/').at(-1) ?? ''
  const canEdit = 'Input' in elements
  const frame = e.surface === 'desktop' ? { borderStyle: 'round' as const, borderDimColor: true } : {}
  const ownTotal = cards.reduce((sum, one) => sum + one.ownSeconds, 0)
  const devTotal = cards.reduce((sum, one) => sum + one.devSeconds, 0)
  const setDraft = (next: SessionDraft | null) => void update($, draft, () => next)

  const draftRow = (current: SessionDraft) =>
    canEdit && (
      <Box key={`draft:${current.key}`} flexDirection="column">
        <Box flexDirection="row" columnGap={1}>
          <elements.Input
            key={`from:${current.key}`}
            label="From"
            placeholder="hh:mm"
            value={current.from}
            onInput={(value: string) => void update($, draft, now => (now ? { ...now, from: value } : now))}
            onSubmit={(value: string) => void update($, draft, now => (now ? { ...now, from: value } : now)).then(() => saveDraft($, onChange))}
          />
          <elements.Input
            key={`to:${current.key}`}
            label="To"
            placeholder="hh:mm"
            value={current.to}
            onInput={(value: string) => void update($, draft, now => (now ? { ...now, to: value } : now))}
            onSubmit={(value: string) => void update($, draft, now => (now ? { ...now, to: value } : now)).then(() => saveDraft($, onChange))}
          />
          <Button key={`save:${current.key}`} variant="secondary" onPress={() => void saveDraft($, onChange)}>Save</Button>
          <Button key={`cancel:${current.key}`} plain onPress={() => setDraft(null)}>Cancel</Button>
        </Box>
        {current.error !== '' && <Text color="red">{current.error}</Text>}
      </Box>
    )

  const sessionRow = (session: CardSession) => {
    if (editing?.key === session.key) return draftRow(editing)
    const range = `${hhmm(session.start)}–${session.isRunning ? 'now' : hhmm(session.end)}`
    const isDeleting = editing?.key === `del:${session.key}`

    return (
      <Box key={`session:${session.key}`} flexDirection="row" columnGap={2}>
        <Text color={session.isRunning ? 'green' : undefined}>{range}</Text>
        <Text dimColor>{formatDuration(session.seconds)}</Text>
        {!session.isRunning && canEdit && !isDeleting && (
          <Button key={`edit:${session.key}`} plain onPress={() => setDraft({ key: session.key, from: hhmm(session.start), to: hhmm(session.end), error: '' })}>
            ✎
          </Button>
        )}
        {!session.isRunning && !isDeleting && (
          <Button key={`ask-delete:${session.key}`} plain onPress={() => setDraft({ key: `del:${session.key}`, from: '', to: '', error: '' })}>✕</Button>
        )}
        {isDeleting && <Text color="yellow">Delete this session?</Text>}
        {isDeleting && <Button key={`delete:${session.key}`} plain onPress={() => void removeSession($, session.key, onChange)}>Yes</Button>}
        {isDeleting && <Button key={`keep:${session.key}`} plain onPress={() => setDraft(null)}>No</Button>}
      </Box>
    )
  }

  const cardBox = (one: Card) => {
    const isOpen = openProject === one.project
    const first = one.sessions[0]
    const last = one.sessions.at(-1)
    const range = first && last ? `${hhmm(first.start)}–${last.isRunning ? 'now' : hhmm(last.end)}` : ''
    const isProject = findProject(view.projects, one.project) !== undefined
    const isAdding = editing?.key === `new:${one.project}`

    return (
      <Box key={`card:${one.project}`} flexDirection="column" {...frame}>
        <Box flexDirection="row" columnGap={1}>
          <Text color={one.isRunning ? 'green' : undefined} dimColor={!one.isRunning}>{one.sessions.length ? '●' : '○'}</Text>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Button key={`toggle:${one.project}`} plain onPress={() => void update($, open, now => (now === one.project ? '' : one.project))}>
              <Text bold wrap="truncate-end">{one.project}</Text>
            </Button>
          </Box>
          {range !== '' && <Text dimColor>{range}</Text>}
          {one.ownSeconds > 0 && <Text>{formatDuration(one.ownSeconds)}</Text>}
          {one.devSeconds >= 60 && <Text color="cyan">{`dev ${formatDuration(one.devSeconds)}`}</Text>}
          {isToday && one.isRunning && <Button key={`stop:${one.project}`} variant="secondary" onPress={() => void stopRunning($, onChange)}>■</Button>}
          {isToday && !one.isRunning && isProject && (
            <Button key={`start:${one.project}`} variant="secondary" onPress={() => void startProject($, one.project, onChange)}>▶</Button>
          )}
          <Button key={`open:${one.project}`} plain onPress={() => void update($, open, now => (now === one.project ? '' : one.project))}>
            {isOpen ? '▾' : '▸'}
          </Button>
        </Box>
        <Box flexDirection="column" paddingLeft={2} display={isOpen ? 'flex' : 'none'}>
          {one.sessions.length === 0 && <Text dimColor>Development time only: no clock session.</Text>}
          {one.sessions.map(sessionRow)}
          {isAdding && editing && draftRow(editing)}
          {!isAdding && isProject && canEdit && (
            <Button key={`add:${one.project}`} plain onPress={() => setDraft({ key: `new:${one.project}`, from: '', to: '', error: '' })}>
              + session
            </Button>
          )}
        </Box>
      </Box>
    )
  }

  const idle = view.projects.filter(one => !cards.some(card => card.project === one.name))

  return (
    <Box flexDirection="column" gap={1}>
      <Box key="header" flexDirection="row" justifyContent="space-between" columnGap={1}>
        <Box flexDirection="row" columnGap={1}>
          <Button key="previous" variant="secondary" onPress={() => void showDay($, shiftDay(view.day, -1))}>◀</Button>
          <Text bold>{isToday ? `Today · ${formatDay(view.day)}` : formatDay(view.day)}</Text>
          {!isToday && <Button key="next" variant="secondary" onPress={() => void showDay($, shiftDay(view.day, 1))}>▶</Button>}
          {!isToday && <Button key="today" plain onPress={() => void showDay($, '')}>Today</Button>}
        </Box>
        <Box flexDirection="row" columnGap={1}>
          <Text dimColor>{`${formatDuration(ownTotal)}${devTotal >= 60 ? ` · dev ${formatDuration(devTotal)}` : ''}`}</Text>
          {isToday && view.clock && <Button key="clock-stop" variant="secondary" onPress={() => void stopRunning($, onChange)}>■</Button>}
          {isToday && !view.clock && (
            <Button key="clock-start" variant="secondary" onPress={() => void update($, picking, now => !now)}>▶</Button>
          )}
          <Button key="browser" variant="secondary" onPress={() => void act($, () => onOpenReport())}>🌐</Button>
          <Button key="app" variant="secondary" onPress={() => void act($, () => onOpenApp())}>🖥</Button>
        </Box>
      </Box>
      {isToday && isPicking && (
        <Box key="pick" flexDirection="row" flexWrap="wrap" columnGap={2}>
          <Text dimColor>Start on:</Text>
          {newRemote && (
            <Button key={`pick-new:${newName}`} plain onPress={() => void startNewProject($, newName, newRemote, onChange)}>{`+ ${newName}`}</Button>
          )}
          {view.projects.map(one => (
            <Button key={`pick:${one.name}`} plain onPress={() => void startProject($, one.name, onChange)}>{one.name}</Button>
          ))}
          <Button key="pick-cancel" plain onPress={() => void update($, picking, () => false)}>Cancel</Button>
        </Box>
      )}
      {message !== '' && <Text key="notice" color="red">{message}</Text>}
      {cards.length === 0 && <Text key="empty" dimColor>Nothing logged on this day.</Text>}
      {cards.map(cardBox)}
      {isToday && idle.length > 0 && (
        <Box key="idle" flexDirection="row" flexWrap="wrap" columnGap={2}>
          <Text dimColor>Start:</Text>
          {idle.map(one => (
            <Button key={`start-idle:${one.name}`} plain onPress={() => void startProject($, one.name, onChange)}>{`▶ ${one.name}`}</Button>
          ))}
        </Box>
      )}
      {view.projects.length === 0 && <Text key="no-projects" dimColor>{'No projects yet: /ts add <name> [<remote>|here]'}</Text>}
    </Box>
  )
}

