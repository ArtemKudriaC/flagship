import { CHIEF_GOALS_MAX, type ChiefSettings } from '../../shared/contract'
import { fail, SourceError, type SquadHandler } from '../source'
import { optionProof, type RealCtx } from './commands'

const AGENT_REFUSAL = /an agent may not/
const AGENT_TEXT = 'Squad refuses this inside a Claude Code session. Open Flagship from the Dock to change the chief.'
const OFF_TEXT = 'The chief is off in machine.yaml.'
const STALE_TEXT = 'That note changed in the meantime. The list is up to date now.'
const SETTINGS_PATH = ['settings', 'chief']

let chain: Promise<unknown> = Promise.resolve()

const serial = <T>(job: () => Promise<T>): Promise<T> => {
  const run = chain.then(job, job)
  chain = run.catch(() => undefined)
  return run
}

const parse = (out: string, what: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(out)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    return fail('failed', `squad chief ${what} gave an answer this app cannot read`)
  }
  return fail('failed', `squad chief ${what} gave an answer this app cannot read`)
}

const count = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback)

async function readGoals(c: RealCtx): Promise<string> {
  const goals = parse(await c.squad(['chief', 'goals', '--json']), 'goals').goals
  return typeof goals === 'string' ? goals : ''
}

const NO_NOTE = /no memory note with id/

interface Memory {
  notes: string[]
  ids: { id: string; text: string }[] | null
}

async function readMemory(c: RealCtx): Promise<Memory> {
  const m = parse(await c.squad(['chief', 'memory', '--json']), 'memory')
  const notes = Array.isArray(m.memory) ? m.memory.filter((l): l is string => typeof l === 'string') : []
  const ids = Array.isArray(m.notes) ? m.notes.filter((x): x is { id: string; text: string } => Boolean(x) && typeof x.id === 'string' && typeof x.text === 'string') : null
  return { notes, ids }
}

const readNotes = async (c: RealCtx): Promise<string[]> => (await readMemory(c)).notes

async function readAll(c: RealCtx): Promise<ChiefSettings> {
  const status = parse(await c.squad(['chief', 'status', '--json']), 'status')
  const base = {
    enabled: status.enabled === true,
    wakeMinutes: count(status.wakeMinutes, 0),
    memory: status.memory === true,
    timeoutSeconds: count(status.timeoutSeconds, 300),
    canPickModel: false,
  }
  if (!base.enabled) return { ...base, goals: '', notes: [] }
  const goals = await readGoals(c)
  const notes = await readNotes(c)
  return { ...base, goals, notes }
}

const publish = (c: RealCtx, value: ChiefSettings): ChiefSettings => {
  c.setLive(SETTINGS_PATH, value)
  return value
}

async function current(c: RealCtx): Promise<ChiefSettings> {
  const have = c.snap.settings.chief
  const now = have ?? publish(c, await readAll(c))
  if (!now.enabled) fail('failed', OFF_TEXT)
  return now
}

async function owner(c: RealCtx, args: string[]): Promise<void> {
  try {
    await c.squad(args)
  } catch (e) {
    if (e instanceof SourceError && AGENT_REFUSAL.test(e.error.message)) fail('failed', AGENT_TEXT)
    throw e
  }
}

const loadSettings: SquadHandler = (_args, ctx) =>
  serial(async () => {
    publish(ctx as RealCtx, await readAll(ctx as RealCtx))
  })

const setGoals: SquadHandler = ({ text }, ctx) =>
  serial(async () => {
    const c = ctx as RealCtx
    if (typeof text !== 'string' || !text.trim()) fail('invalid-command', 'Write the goals first, or use Clear')
    if ([...text].length > CHIEF_GOALS_MAX) fail('invalid-command', `The goals are at most ${CHIEF_GOALS_MAX} characters`)
    const now = await current(c)
    await owner(c, ['chief', 'goals', optionProof(text)])
    publish(c, { ...now, goals: await readGoals(c) })
  })

const clearGoals: SquadHandler = (_args, ctx) =>
  serial(async () => {
    const c = ctx as RealCtx
    const now = await current(c)
    await owner(c, ['chief', 'goals', '--clear'])
    publish(c, { ...now, goals: await readGoals(c) })
  })

const forget: SquadHandler = ({ n, text }, ctx) =>
  serial(async () => {
    const c = ctx as RealCtx
    if (!Number.isInteger(n) || n < 1) fail('invalid-command', 'The note number is a whole number from 1')
    const now = await current(c)
    const { notes, ids } = await readMemory(c)
    const id = ids?.find((x) => x.text === text)?.id
    if (ids ? !id : notes[n - 1] !== text) {
      publish(c, { ...now, notes })
      fail('failed', STALE_TEXT)
    }
    try {
      await owner(c, ['chief', 'memory', ...(id ? ['--forget-id', id] : ['--forget', String(n)])])
    } catch (e) {
      if (!(e instanceof SourceError) || !NO_NOTE.test(e.error.message)) throw e
      publish(c, { ...now, notes: await readNotes(c) })
      fail('failed', STALE_TEXT)
    }
    publish(c, { ...now, notes: await readNotes(c) })
  })

const clearMemory: SquadHandler = (_args, ctx) =>
  serial(async () => {
    const c = ctx as RealCtx
    const now = await current(c)
    await owner(c, ['chief', 'memory', '--clear'])
    publish(c, { ...now, notes: await readNotes(c) })
  })

export const chiefSettingsHandlers = {
  'chief.loadSettings': loadSettings,
  'chief.setGoals': setGoals,
  'chief.clearGoals': clearGoals,
  'chief.forget': forget,
  'chief.clearMemory': clearMemory,
}
