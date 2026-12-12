import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { IDLE_LIVE, type LeadLive } from '../../src/shared/contract'
import { LeadStreams, reduceLive, stepText } from '../../src/data/squad/leadstream'

const run = (events: Record<string, unknown>[]): LeadLive => events.reduce<LeadLive>((s, e) => reduceLive(s, e, 't'), { ...IDLE_LIVE, todos: [] })
const tool = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
const result = (toolId: string, content: string) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: toolId, content }] } })
const delta = (text: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })

test('text streams from deltas, a new text block starts fresh, and the result ends the turn', () => {
  const s = run([delta('Hel'), delta('lo'), { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } }, delta('Next')])
  assert.equal(s.text, 'Next')
  assert.equal(s.done, false)
  assert.equal(run([delta('x'), { type: 'result', subtype: 'success' }]).done, true)
})

test('tool calls become steps, task tools become todos, and sub-agent events are ignored', () => {
  const s = run([
    tool('a', 'Bash', { command: 'squad status', description: 'Read squad status' }),
    tool('b', 'TaskCreate', { subject: 'Find the limit' }),
    result('b', 'Task #4 created successfully: Find the limit'),
    tool('c', 'TaskCreate', { subject: 'Answer' }),
    result('c', 'Task #5 created successfully: Answer'),
    tool('d', 'TaskUpdate', { taskId: '4', status: 'completed' }),
    tool('e', 'TaskUpdate', { taskId: '5', status: 'in_progress' }),
    { ...tool('f', 'Bash', { command: 'rm -rf /tmp/x' }), parent_tool_use_id: 'sub' },
    tool('g', 'Read', { file_path: '/repo/docs/retry.md' }),
  ])
  assert.deepEqual(s.steps.map((x) => x.text), ['Read squad status', 'Read retry.md'])
  assert.deepEqual(s.todos, [
    { id: '4', text: 'Find the limit', status: 'completed' },
    { id: '5', text: 'Answer', status: 'in_progress' },
  ])
  assert.deepEqual(run([tool('a', 'TaskCreate', { subject: 'x' }), result('a', 'Task #1 created'), tool('b', 'TaskUpdate', { taskId: '1', status: 'deleted' })]).todos, [])
  assert.deepEqual(run([tool('a', 'TodoWrite', { todos: [{ content: 'Do it', activeForm: 'Doing it', status: 'in_progress' }, { content: 'Ship', status: 'bogus' }] })]).todos, [
    { id: '1', text: 'Doing it', status: 'in_progress' },
    { id: '2', text: 'Ship', status: 'pending' },
  ])
})

test('step text names the tool by what it does', () => {
  assert.equal(stepText('Monitor', { description: 'squad wait' }), 'Waiting: squad wait')
  assert.equal(stepText('Grep', { pattern: 'retry' }), 'Search retry')
  assert.equal(stepText('Bash', { command: 'ls -la' }), 'ls -la')
  assert.equal(stepText('Mystery', {}), 'Mystery')
})

test('a lead stream resumes the session in the squad root, relays turns, interrupts and closes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-stream-'))
  const log = path.join(dir, 'log.json')
  const bin = path.join(import.meta.dirname, 'fake-claude.mjs')
  fs.chmodSync(bin, 0o755)
  const seen: (LeadLive | undefined)[] = []
  let wake = () => {}
  const streams = new LeadStreams({
    bin,
    root: dir,
    env: { ...process.env, FAKE_CLAUDE_LOG: log, SQUAD_ROLE: 'thread', CLAUDECODE: '1' },
    throttleMs: 5,
    onLive: (_p, live) => {
      seen.push(live)
      wake()
    },
  })
  const until = (ok: () => boolean) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timed out')), 5000)
      const check = () => {
        if (ok()) {
          clearTimeout(t)
          resolve()
        }
      }
      wake = check
      check()
    })

  streams.open('ai-core', 'abc-123')
  assert.equal(streams.has('ai-core'), true)
  assert.equal(streams.say('ai-core', 'inbox: 1 new task(s)'), true)
  await until(() => streams.live('ai-core').done && streams.live('ai-core').text !== '')
  const live = streams.live('ai-core')
  assert.equal(live.text, 'Got: inbox: 1 new task(s)')
  assert.deepEqual(live.steps.map((s) => s.text), ['List files'])
  assert.equal(live.stream, true)

  const started = JSON.parse(fs.readFileSync(log, 'utf8'))
  assert.deepEqual(started.argv.slice(-2), ['--resume', 'abc-123'])
  assert.ok(started.argv.includes('stream-json') && started.argv.includes('auto'))
  assert.equal(started.project, 'ai-core')
  assert.equal(started.role, null)
  assert.equal(fs.realpathSync(started.cwd), fs.realpathSync(dir))

  streams.say('ai-core', 'hang')
  await until(() => !streams.live('ai-core').done && streams.live('ai-core').text === 'Got: hang')
  assert.equal(streams.interrupt('ai-core'), true)
  await until(() => streams.live('ai-core').done)

  streams.close('ai-core')
  assert.equal(streams.has('ai-core'), false)
  assert.equal(seen.at(-1), undefined)
  assert.equal(streams.say('ai-core', 'x'), false)
  assert.equal(streams.interrupt('ai-core'), false)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('the real source adopts a running lead only when squad can hand it over, and relays squad wait lines into it', async () => {
  const { SquadSource } = await import('../../src/data/squad/SquadSource')
  const { areas } = await import('../../src/data/areas')
  const { raw } = await import('./world')
  const run = async (external: boolean) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-adopt-'))
    fs.mkdirSync(path.join(dir, '.claude', 'squad', 'app'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.claude', 'squad', 'app', 'lead.id'), 'lead-app-1\n')
    const calls: string[][] = []
    let waits = 0
    const exec = async (_file: string, args: string[]) => {
      calls.push(args)
      if (args[0] === 'snapshot') return { stdout: JSON.stringify(raw()), stderr: '' }
      if (args[0] === 'start' && args[1] === '--help') return { stdout: external ? 'usage: squad start <p> [--external <id> --pid <pid>]' : 'usage: squad start <p>', stderr: '' }
      if (args[0] === 'start') return { stdout: '', stderr: '' }
      if (args[0] === 'wait') {
        waits++
        if (waits === 1) return { stdout: 'rearm: still listening\n', stderr: '' }
        if (waits === 2) return { stdout: 'asleep: the project is idle\n', stderr: '' }
        if (waits === 3) return { stdout: 'inbox: 1 new task(s); run bin/squad inbox app\n', stderr: '' }
        return { stdout: 'replaced: another wait took over\n', stderr: '' }
      }
      throw Object.assign(new Error('no'), { code: 1, stdout: '', stderr: 'no', timedOut: false })
    }
    const source = new SquadSource(areas, { root: dir, userData: dir, exec, leadStream: true, claude: path.join(import.meta.dirname, 'fake-claude.mjs'), pollMs: 3_600_000, detectMs: 3_600_000 })
    await source.start(() => {})
    const t0 = Date.now()
    while (Date.now() - t0 < 4000 && !(external ? source.snapshot().live?.app?.done && source.snapshot().live?.app?.text : calls.some((c) => c[1] === '--help'))) await new Promise((r) => setTimeout(r, 20))
    const out = { calls, live: structuredClone(source.snapshot().live), turn: await source.liveTurn('app') }
    source.stop()
    fs.rmSync(dir, { recursive: true, force: true })
    return out
  }
  const off = await run(false)
  assert.equal(off.calls.some((c) => c.includes('--external') || c[0] === 'wait'), false)
  assert.equal(off.live?.app, undefined)

  const on = await run(true)
  assert.deepEqual(on.calls.find((c) => c.includes('--external')), ['start', 'app', '--external', 'lead-app-1', '--pid', String(process.pid)])
  assert.equal(on.calls.some((c) => c.includes('--external') && c[1] !== 'app'), false)
  assert.equal(on.live?.app?.text, 'Got: inbox: 1 new task(s); run bin/squad inbox app')
  assert.equal(on.turn.text, on.live?.app?.text)
})
