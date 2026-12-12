import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { areas } from '../../src/data/areas'
import { area as chiefArea } from '../../src/data/areas/chief'
import { FakeSource } from '../../src/data/fake/FakeSource'
import { readOnlyError } from '../../src/data/readonly'
import { SourceError } from '../../src/data/source'
import { SquadSource } from '../../src/data/squad/SquadSource'
import { applyOps } from '../../src/renderer/store'
import { noteParts } from '../../src/renderer/areas/rest/chief-notes'
import { validateCommand, type ChiefSettings, type Command, type Op } from '../../src/shared/contract'
import { raw, stub } from './world'

const NOTES = ['- 2026-12-01 t1 first', '- 2026-12-02 t2 second', '- 2026-12-03 t3 third']

const loaded = (over: Partial<ChiefSettings> = {}): ChiefSettings => ({
  enabled: true, wakeMinutes: 30, memory: true, timeoutSeconds: 300, goals: 'old goals', notes: [...NOTES], canPickModel: false, ...over,
})

interface Squad { goals: string; notes: string[]; status: object; ids?: boolean; onRead?: () => void }

const idOf = (t: string): string => Buffer.from(t).toString('hex').slice(-16).padStart(16, '0')

const fakeSquad = (state: Squad) => (args: string[]): string => {
  const [chief, sub, ...rest] = args
  if (chief !== 'chief') return '{}'
  if (sub === 'status') return JSON.stringify(state.status)
  if (sub === 'goals') {
    if (rest[0] === '--clear') state.goals = ''
    else if (rest[0] !== '--json') state.goals = rest[0]
    return JSON.stringify({ goals: state.goals })
  }
  if (sub === 'memory') {
    if (rest[0] === '--forget') state.notes.splice(Number(rest[1]) - 1, 1)
    else if (rest[0] === '--forget-id') {
      const at = state.notes.findIndex((t) => idOf(t) === rest[1])
      if (at < 0) throw new SourceError({ code: 'failed', message: `squad: chief: no memory note with id ${rest[1]}` })
      state.notes.splice(at, 1)
    } else if (rest[0] === '--clear') state.notes = []
    state.onRead?.()
    return JSON.stringify(state.ids ? { memory: state.notes, notes: state.notes.map((t) => ({ id: idOf(t), text: t })) } : { memory: state.notes })
  }
  return '{}'
}

const state = (over: Partial<Squad> = {}): Squad => ({
  goals: 'old goals',
  notes: [...NOTES],
  status: { enabled: true, wakeMinutes: 30, memory: true, timeoutSeconds: 300 },
  ...over,
})

const argv = (s: ReturnType<typeof stub>) => s.squad.map((c) => c.args)

const rejectsWith = (p: Promise<unknown>, code: string, message: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof SourceError && e.error.code === code && message.test(e.error.message))

test('chief.loadSettings reads status, goals and notes and keeps them at settings.chief', async () => {
  const s = stub(fakeSquad(state()))
  await s.run({ name: 'chief.loadSettings', args: {} })
  assert.deepEqual(argv(s), [['chief', 'status', '--json'], ['chief', 'goals', '--json'], ['chief', 'memory', '--json']])
  assert.deepEqual(s.ctx.snap.settings.chief, loaded())
})

test('chief.loadSettings reads nothing more when the chief is off', async () => {
  const s = stub(fakeSquad(state({ status: { enabled: false, wakeMinutes: 0, memory: false, timeoutSeconds: 300 } })))
  await s.run({ name: 'chief.loadSettings', args: {} })
  assert.deepEqual(argv(s), [['chief', 'status', '--json']])
  assert.deepEqual(s.ctx.snap.settings.chief, loaded({ enabled: false, wakeMinutes: 0, memory: false, goals: '', notes: [] }))
})

test('chief.loadSettings refuses an answer that is not JSON', async () => {
  const s = stub(() => 'not json')
  await rejectsWith(s.run({ name: 'chief.loadSettings', args: {} }), 'failed', /cannot read/)
  assert.equal(s.ctx.snap.settings.chief, undefined)
})

test('chief.setGoals sends the text, then reads the goals back', async () => {
  const squad = state()
  const s = stub(fakeSquad(squad))
  s.ctx.snap.settings.chief = loaded()
  await s.run({ name: 'chief.setGoals', args: { text: 'Ship on Friday.\nStay small.' } })
  assert.deepEqual(argv(s), [['chief', 'goals', 'Ship on Friday.\nStay small.'], ['chief', 'goals', '--json']])
  assert.equal(s.ctx.snap.settings.chief?.goals, 'Ship on Friday.\nStay small.')
  assert.deepEqual(s.ctx.snap.settings.chief?.notes, NOTES)
})

test('chief.setGoals loads the chief first when it was never loaded', async () => {
  const s = stub(fakeSquad(state()))
  await s.run({ name: 'chief.setGoals', args: { text: 'new' } })
  assert.deepEqual(argv(s).map((a) => a.slice(0, 3).join(' ')), ['chief status --json', 'chief goals --json', 'chief memory --json', 'chief goals new', 'chief goals --json'])
})

test('chief.setGoals takes 4000 characters and refuses 4001 before spawning anything', async () => {
  const ok = stub(fakeSquad(state()))
  ok.ctx.snap.settings.chief = loaded()
  await ok.run({ name: 'chief.setGoals', args: { text: 'a'.repeat(4000) } })
  assert.equal(argv(ok)[0][2].length, 4000)
  const emoji = stub(fakeSquad(state()))
  emoji.ctx.snap.settings.chief = loaded()
  await emoji.run({ name: 'chief.setGoals', args: { text: '😀'.repeat(4000) } })
  assert.equal(argv(emoji).length, 2)
  const long = stub(fakeSquad(state()))
  long.ctx.snap.settings.chief = loaded()
  await rejectsWith(long.run({ name: 'chief.setGoals', args: { text: 'a'.repeat(4001) } }), 'invalid-command', /at most 4000/)
  await rejectsWith(long.run({ name: 'chief.setGoals', args: { text: '😀'.repeat(4001) } }), 'invalid-command', /at most 4000/)
  assert.deepEqual(argv(long), [])
})

test('chief.setGoals refuses empty text, which squad would read as a request to print', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded()
  await rejectsWith(s.run({ name: 'chief.setGoals', args: { text: '  \n' } }), 'invalid-command', /Write the goals/)
  assert.deepEqual(argv(s), [])
})

for (const text of ['--clear', '--json', '--forget 1', '-x first']) {
  test(`chief.setGoals keeps ${JSON.stringify(text)} as one text argument`, async () => {
    const s = stub(fakeSquad(state()))
    s.ctx.snap.settings.chief = loaded()
    await s.run({ name: 'chief.setGoals', args: { text } })
    assert.deepEqual(argv(s)[0], ['chief', 'goals', text.startsWith('--') ? ` ${text}` : text])
  })
}

test('chief.clearGoals sends --clear and reads the goals back', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded()
  await s.run({ name: 'chief.clearGoals', args: {} })
  assert.deepEqual(argv(s), [['chief', 'goals', '--clear'], ['chief', 'goals', '--json']])
  assert.equal(s.ctx.snap.settings.chief?.goals, '')
})

test('chief.forget reads the list, forgets the line and reads the list again', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded()
  await s.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } })
  assert.deepEqual(argv(s), [['chief', 'memory', '--json'], ['chief', 'memory', '--forget', '2'], ['chief', 'memory', '--json']])
  assert.deepEqual(s.ctx.snap.settings.chief?.notes, [NOTES[0], NOTES[2]])
})

test('chief.forget refuses a stale number: the text at n changed, nothing is forgotten, the list is refreshed', async () => {
  const squad = state({ notes: ['- 2026-12-01 t1 first', '- 2026-12-03 t3 third'] })
  const s = stub(fakeSquad(squad))
  s.ctx.snap.settings.chief = loaded()
  await rejectsWith(s.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } }), 'failed', /changed in the meantime/)
  assert.deepEqual(argv(s), [['chief', 'memory', '--json']])
  assert.deepEqual(s.ctx.snap.settings.chief?.notes, squad.notes)
  await rejectsWith(s.run({ name: 'chief.forget', args: { n: 3, text: NOTES[2] } }), 'failed', /changed in the meantime/)
  assert.equal(argv(s).some((a) => a.includes('--forget')), false)
})

test('chief.forget uses the note id when squad gives ids, even when the lines moved', async () => {
  const squad = state({ ids: true, notes: ['- 2026-12-04 t4 newer', ...NOTES] })
  const s = stub(fakeSquad(squad))
  s.ctx.snap.settings.chief = loaded()
  await s.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } })
  assert.deepEqual(argv(s)[1], ['chief', 'memory', '--forget-id', idOf(NOTES[1])])
  assert.deepEqual(squad.notes, ['- 2026-12-04 t4 newer', NOTES[0], NOTES[2]])
  assert.deepEqual(s.ctx.snap.settings.chief?.notes, squad.notes)
})

test('chief.forget by id: a note written between the read and the forget does not move the target', async () => {
  const squad = state({ ids: true })
  let reads = 0
  squad.onRead = () => {
    if (++reads === 1) squad.notes.unshift('- 2026-12-05 t5 written meanwhile')
  }
  const s = stub(fakeSquad(squad))
  s.ctx.snap.settings.chief = loaded()
  await s.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } })
  assert.deepEqual(squad.notes, ['- 2026-12-05 t5 written meanwhile', NOTES[0], NOTES[2]])
})

test('chief.forget by id: a note that is gone refreshes the list and forgets nothing', async () => {
  const squad = state({ ids: true, notes: [NOTES[0], NOTES[2]] })
  const s = stub(fakeSquad(squad))
  s.ctx.snap.settings.chief = loaded()
  await rejectsWith(s.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } }), 'failed', /changed in the meantime/)
  assert.equal(argv(s).some((a) => a.includes('--forget-id') || a.includes('--forget')), false)
  const gone = state({ ids: true })
  let reads = 0
  gone.onRead = () => {
    if (++reads === 1) gone.notes.splice(1, 1)
  }
  const t = stub(fakeSquad(gone))
  t.ctx.snap.settings.chief = loaded()
  await rejectsWith(t.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } }), 'failed', /changed in the meantime/)
  assert.deepEqual(t.ctx.snap.settings.chief?.notes, [NOTES[0], NOTES[2]])
})

test('chief.forget takes a whole number from 1', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded()
  for (const n of [0, -1, 1.5]) await rejectsWith(s.run({ name: 'chief.forget', args: { n, text: NOTES[0] } }), 'invalid-command', /whole number/)
  assert.deepEqual(argv(s), [])
})

test('two forgets in a row run one after the other and each reads a fresh list', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded()
  await Promise.all([
    s.run({ name: 'chief.forget', args: { n: 3, text: NOTES[2] } }),
    s.run({ name: 'chief.forget', args: { n: 2, text: NOTES[1] } }),
  ])
  assert.deepEqual(argv(s), [
    ['chief', 'memory', '--json'], ['chief', 'memory', '--forget', '3'], ['chief', 'memory', '--json'],
    ['chief', 'memory', '--json'], ['chief', 'memory', '--forget', '2'], ['chief', 'memory', '--json'],
  ])
  assert.deepEqual(s.ctx.snap.settings.chief?.notes, [NOTES[0]])
})

test('chief.clearMemory sends --clear and reads the list back', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded()
  await s.run({ name: 'chief.clearMemory', args: {} })
  assert.deepEqual(argv(s), [['chief', 'memory', '--clear'], ['chief', 'memory', '--json']])
  assert.deepEqual(s.ctx.snap.settings.chief?.notes, [])
})

test('with the chief off every write is refused before squad is started', async () => {
  const s = stub(fakeSquad(state()))
  s.ctx.snap.settings.chief = loaded({ enabled: false })
  for (const cmd of [
    { name: 'chief.setGoals', args: { text: 'x' } },
    { name: 'chief.clearGoals', args: {} },
    { name: 'chief.forget', args: { n: 1, text: NOTES[0] } },
    { name: 'chief.clearMemory', args: {} },
  ] as Command[]) await rejectsWith(s.run(cmd), 'failed', /The chief is off in machine\.yaml\./)
  assert.deepEqual(argv(s), [])
})

test('squad refusing an agent caller becomes one plain error', async () => {
  const refuse = Object.assign(new Error('x'), { code: 1, stdout: '', stderr: 'squad: chief: only the owner sets the goals; an agent may not', timedOut: false })
  const s = stub((args) => {
    if (args[2] === '--clear' || (args[1] === 'goals' && args[2] !== '--json')) throw refuse
    return fakeSquad(state())(args)
  })
  s.ctx.snap.settings.chief = loaded()
  await rejectsWith(s.run({ name: 'chief.setGoals', args: { text: 'x' } }), 'failed', /^Squad refuses this inside a Claude Code session\. Open Flagship from the Dock to change the chief\.$/)
  await rejectsWith(s.run({ name: 'chief.clearGoals', args: {} }), 'failed', /Claude Code session/)
  assert.equal(s.ctx.snap.settings.chief?.goals, 'old goals')
})

test('other squad failures keep squad\'s own line', async () => {
  const s = stub((args) => {
    if (args[2] === '--clear') throw Object.assign(new Error('x'), { code: 1, stdout: '', stderr: 'squad: disk is full', timedOut: false })
    return fakeSquad(state())(args)
  })
  s.ctx.snap.settings.chief = loaded()
  await rejectsWith(s.run({ name: 'chief.clearMemory', args: {} }), 'failed', /disk is full/)
})

test('the squad calls never carry an agent variable', async () => {
  const s = stub(fakeSquad(state()))
  await s.run({ name: 'chief.loadSettings', args: {} })
  await s.run({ name: 'chief.clearMemory', args: {} })
  for (const c of s.squad) {
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT']) assert.equal(c.opts.env[k], undefined)
  }
})

test('the four writes are refused in read-only mode and the load is not', () => {
  for (const name of ['chief.setGoals', 'chief.clearGoals', 'chief.forget', 'chief.clearMemory'] as const) {
    assert.equal(readOnlyError({ name, args: {} } as Command, true)?.code, 'read-only', name)
  }
  assert.equal(readOnlyError({ name: 'chief.loadSettings', args: {} }, true), null)
})

test('the new commands check their arguments', () => {
  const code = (c: unknown) => (validateCommand(c) as { code?: string }).code
  assert.equal(code({ name: 'chief.setGoals', args: {} }), 'invalid-command')
  assert.equal(code({ name: 'chief.forget', args: { n: '2', text: 'x' } }), 'invalid-command')
  assert.equal(code({ name: 'chief.forget', args: { n: 2 } }), 'invalid-command')
  assert.equal(code({ name: 'chief.loadSettings', args: { x: 1 } }), 'invalid-command')
  assert.equal(code({ name: 'chief.setGoals', args: { text: 'x' } }), undefined)
  assert.equal(code({ name: 'chief.forget', args: { n: 2, text: 'x' } }), undefined)
})

test('a note line splits into a date and a text, with or without the turn id', () => {
  assert.deepEqual(noteParts('- 2026-12-11 t3 the owner likes short answers'), { date: '2026-12-11', text: 'the owner likes short answers' })
  assert.deepEqual(noteParts('- 2026-12-11 older note'), { date: '2026-12-11', text: 'older note' })
  assert.deepEqual(noteParts('- no date here'), { date: '', text: 'no date here' })
})

test('the real source reads nothing from the chief until chief.loadSettings runs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-chief-'))
  const calls: string[][] = []
  const squad = fakeSquad(state())
  const exec = async (_file: string, args: string[]) => {
    calls.push(args)
    if (args[0] === 'snapshot') return { stdout: JSON.stringify(raw()), stderr: '' }
    if (args[0] === 'chief') return { stdout: squad(args), stderr: '' }
    throw Object.assign(new Error('no'), { code: 1, stdout: '', stderr: 'no', timedOut: false })
  }
  const only = { ...chiefArea, rules: [], fake: {} }
  const source = new SquadSource([only], { root: dir, userData: dir, exec })
  const ops: Op[] = []
  const first = await source.start((o) => void ops.push(...o))
  await source.run({ name: 'lead.stop', args: { project: 'app' } }).catch(() => undefined)
  await source.run({ name: 'lead.stop', args: { project: 'app' } }).catch(() => undefined)
  assert.equal(calls.some((a) => a[0] === 'chief'), false)
  assert.equal(first.settings.chief, undefined)
  assert.equal(source.snapshot().settings.chief, undefined)

  await source.run({ name: 'chief.loadSettings', args: {} })
  const chiefCalls = calls.filter((a) => a[0] === 'chief')
  assert.deepEqual(chiefCalls, [['chief', 'status', '--json'], ['chief', 'goals', '--json'], ['chief', 'memory', '--json']])
  assert.deepEqual(source.snapshot().settings.chief, loaded())
  assert.deepEqual(applyOps(first, ops).settings.chief, loaded())

  await source.run({ name: 'lead.stop', args: { project: 'app' } }).catch(() => undefined)
  assert.equal(calls.filter((a) => a[0] === 'chief').length, 3)
  assert.deepEqual(source.snapshot().settings.chief, loaded())
  source.stop()
})

const repo = path.resolve(import.meta.dirname, '..', '..')
const fakeSource = () => new FakeSource({ fixtures: path.join(repo, 'fixtures', 'squad-root'), scenarios: path.join(repo, 'fixtures', 'scenarios'), areas })

test('the fake source has goals, twelve notes and a status, and can pick a model', async () => {
  const source = fakeSource()
  const snap = await source.start(() => {})
  const c = snap.settings.chief!
  assert.equal(c.enabled, true)
  assert.equal(c.notes.length, 12)
  assert.ok(c.goals.length > 0)
  assert.equal(c.canPickModel, true)
  assert.equal(c.wakeMinutes, 30)
  source.stop()
})

test('the fake source runs the same commands and patches the screen to match', async () => {
  const ops: Op[] = []
  const source = fakeSource()
  let view = structuredClone(await source.start((o) => void ops.push(...o)))
  const notes = view.settings.chief!.notes
  const same = () => assert.deepEqual(JSON.parse(JSON.stringify(source.snapshot().settings.chief)), view.settings.chief)

  await source.run({ name: 'chief.setGoals', args: { text: 'Only this.' } })
  view = applyOps(view, ops.splice(0))
  assert.equal(view.settings.chief?.goals, 'Only this.')
  same()
  await source.run({ name: 'chief.clearGoals', args: {} })
  view = applyOps(view, ops.splice(0))
  assert.equal(view.settings.chief?.goals, '')
  same()
  await assert.rejects(source.run({ name: 'chief.setGoals', args: { text: 'a'.repeat(4001) } }), /at most 4000/)
  await assert.rejects(source.run({ name: 'chief.forget', args: { n: 1, text: 'not that note' } }), /changed in the meantime/)
  await source.run({ name: 'chief.forget', args: { n: 12, text: notes[11] } })
  view = applyOps(view, ops.splice(0))
  assert.deepEqual(view.settings.chief?.notes, notes.slice(0, 11))
  same()
  await source.run({ name: 'chief.clearMemory', args: {} })
  view = applyOps(view, ops.splice(0))
  assert.deepEqual(view.settings.chief?.notes, [])
  same()
  await source.run({ name: 'chief.loadSettings', args: {} })
  source.stop()
})

test('the fake source refuses writes while the chief is off', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-chief-fx-'))
  fs.cpSync(path.join(repo, 'fixtures', 'squad-root'), fixtures, { recursive: true })
  const file = path.join(fixtures, 'chief-settings.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), enabled: false }))
  const source = new FakeSource({ fixtures, scenarios: path.join(repo, 'fixtures', 'scenarios'), areas })
  try {
    await source.start(() => {})
    await assert.rejects(source.run({ name: 'chief.setGoals', args: { text: 'x' } }), /off in machine\.yaml/)
    await assert.rejects(source.run({ name: 'chief.clearMemory', args: {} }), /off in machine\.yaml/)
  } finally {
    source.stop()
  }
})
