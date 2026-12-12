import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import {
  buildLimits,
  parseUsage,
  percentLeft,
  readUsage,
  resetWhen,
  UsagePoller,
  USAGE_ARGS,
  usageRequestLine,
  type UsageChild,
  type UsageSpawn,
} from '../../src/data/squad/usage'

const answer = (rate_limits: unknown) => ({ session: {}, rate_limits })
const win = (utilization: number, resets_at = '2026-12-16T14:00:00.312081+00:00') => ({ utilization, resets_at })

test('a captured answer gives one row per window with percent left and the reset instant', () => {
  const w = parseUsage(answer({ five_hour: win(38, '2026-12-11T16:40:00+00:00'), seven_day: win(59.4), seven_day_opus: null }))
  assert.deepEqual(w?.map((x) => [x.key, x.left]), [['five_hour', 62], ['seven_day', 41]])
  assert.equal(w?.[0].resets?.toISOString(), '2026-12-11T16:40:00.000Z')
  assert.equal(w?.[1].resets?.toISOString(), '2026-12-16T14:00:00.312Z')
})

test('percent left rounds and clamps to 0..100', () => {
  assert.equal(percentLeft(59.6), 40)
  assert.equal(percentLeft(59.4), 41)
  assert.equal(percentLeft(130), 0)
  assert.equal(percentLeft(-5), 100)
})

test('a missing or null window is skipped; no window at all is no answer', () => {
  assert.deepEqual(parseUsage(answer({ five_hour: null, seven_day: win(78) }))?.map((x) => x.key), ['seven_day'])
  assert.equal(parseUsage(answer({ five_hour: null, seven_day: null })), null)
  assert.equal(parseUsage(answer({ five_hour: { utilization: 'x' } })), null)
  assert.equal(parseUsage({}), null)
  assert.equal(parseUsage(null), null)
})

test('reset time reads as a clock time today and as a weekday with a clock time later', () => {
  const now = new Date(2026, 11, 11, 12, 0)
  assert.equal(resetWhen(new Date(2026, 11, 11, 16, 40), now), 'at 16:40')
  assert.equal(resetWhen(new Date(2026, 11, 14, 9, 0), now), 'Monday 09:00')
  assert.equal(resetWhen(new Date(2026, 11, 14, 8, 59, 59, 700), now), 'Monday 09:00')
  assert.equal(resetWhen(null, now), '')
})

test('rows match the board, the battery follows the week, a low window names its refill', () => {
  const now = new Date(2026, 11, 11, 12, 0)
  const at = (d: Date) => d.toISOString()
  const ok = buildLimits(parseUsage(answer({ five_hour: win(38, at(new Date(2026, 11, 11, 16, 40))), seven_day: win(59, at(new Date(2026, 11, 14, 9, 0))) })), now)
  assert.equal(ok.percentLeft, 41)
  assert.equal(ok.state, 'ok')
  assert.equal(ok.refill, '')
  assert.deepEqual(ok.windows, [
    { label: 'Claude Code, 5 hours', percentLeft: 62, resets: 'resets at 16:40' },
    { label: 'Claude Code, this week', percentLeft: 41, resets: 'resets Monday 09:00' },
  ])
  assert.equal(ok.unknown, undefined)
  const low = buildLimits(parseUsage(answer({ five_hour: win(85, at(new Date(2026, 11, 11, 16, 40))), seven_day: win(10, at(new Date(2026, 11, 14, 9, 0))) })), now)
  assert.equal(low.state, 'low')
  assert.equal(low.refill, 'Refills at 16:40')
  const used = buildLimits(parseUsage(answer({ five_hour: win(100, at(new Date(2026, 11, 11, 16, 40))), seven_day: win(10) })), now)
  assert.equal(used.state, 'used')
  assert.equal(used.percentLeft, 90)
})

test('an account with only the week window shows only that window and still fills the battery', () => {
  const l = buildLimits(parseUsage(answer({ five_hour: null, seven_day: win(78) })), new Date(2026, 11, 11))
  assert.equal(l.percentLeft, 22)
  assert.deepEqual(l.windows.map((w) => [w.label, w.percentLeft, w.resets]), [['Claude Code, this week', 22, l.windows[0].resets]])
})

test('no answer builds the unknown state, never 100', () => {
  const l = buildLimits(null, new Date())
  assert.equal(l.unknown, true)
  assert.equal(l.windows.length, 0)
  assert.equal(l.percentLeft, 0)
})

interface Spy {
  file: string
  args: string[]
  env: NodeJS.ProcessEnv
  cwd: string
  stdin: string[]
  killed: number
  child: EventEmitter & { stdout: EventEmitter }
}

function stub(reply?: (spy: Spy) => void): { spawn: UsageSpawn; spy: Spy } {
  const spy = { stdin: [], killed: 0 } as unknown as Spy
  const spawn: UsageSpawn = (file, args, opts) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter() })
    Object.assign(spy, { file, args, env: opts.env, cwd: opts.cwd, child })
    const c = child as unknown as UsageChild & EventEmitter
    Object.assign(c, {
      stdin: { write: (s: string) => (spy.stdin.push(s), void queueMicrotask(() => reply?.(spy))) },
      kill: () => void spy.killed++,
    })
    return c
  }
  return { spawn, spy }
}

const line = (o: unknown) => JSON.stringify(o) + '\n'
const ENV = { PATH: '/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CODE_ENTRYPOINT: 'cli', KEEP: 'yes' }

test('the spawned process gets the argv, no prompt, the control request on stdin, a clean env, and is killed', async () => {
  const body = answer({ seven_day: win(78) })
  const { spawn, spy } = stub((s) => s.child.stdout.emit('data', Buffer.from(line({ type: 'system' }) + line({ type: 'control_response', response: { subtype: 'success', request_id: 'flagship_usage', response: body } }))))
  const got = await readUsage({ spawn, claude: '/x/claude', env: ENV })
  assert.deepEqual(got, body)
  assert.equal(spy.file, '/x/claude')
  assert.deepEqual(spy.args, USAGE_ARGS)
  assert.equal(spy.args.includes('--model') && spy.args[spy.args.indexOf('--model') + 1], 'haiku')
  assert.deepEqual(spy.stdin, [usageRequestLine()])
  assert.deepEqual(JSON.parse(spy.stdin[0]), { type: 'control_request', request_id: 'flagship_usage', request: { subtype: 'get_usage', skip_behaviors: true } })
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT']) assert.equal(spy.env[k], undefined, k)
  assert.equal(spy.env.KEEP, 'yes')
  assert.equal(spy.killed, 1)
})

test('an answer split across chunks is still read', async () => {
  const body = answer({ seven_day: win(10) })
  const text = line({ type: 'control_response', response: { subtype: 'success', request_id: 'flagship_usage', response: body } })
  const { spawn } = stub((s) => {
    s.child.stdout.emit('data', text.slice(0, 20))
    s.child.stdout.emit('data', text.slice(20))
  })
  assert.deepEqual(await readUsage({ spawn, claude: '/x/claude', env: ENV }), body)
})

test('a refused request gives no answer and the child is killed', async () => {
  const { spawn, spy } = stub((s) => s.child.stdout.emit('data', line({ type: 'control_response', response: { subtype: 'error', request_id: 'flagship_usage', error: 'no' } })))
  assert.equal(await readUsage({ spawn, claude: '/x/claude', env: ENV }), null)
  assert.equal(spy.killed, 1)
})

test('a call with no answer times out and the child is killed', async () => {
  const { spawn, spy } = stub()
  assert.equal(await readUsage({ spawn, claude: '/x/claude', env: ENV, timeout: 20 }), null)
  assert.equal(spy.killed, 1)
})

test('a child that exits early, or a missing claude, gives no answer', async () => {
  const { spawn } = stub((s) => s.child.emit('exit'))
  assert.equal(await readUsage({ spawn, claude: '/x/claude', env: ENV }), null)
  let spawned = 0
  assert.equal(await readUsage({ spawn: () => (spawned++, null as never), claude: null, env: ENV }), null)
  assert.equal(spawned, 0)
})

test('the poller starts unknown, fills on the first answer, keeps the last good answer on a failure, and gaps open refreshes', async () => {
  const seen: unknown[] = []
  let t = 1_000_000
  let next: unknown = answer({ seven_day: win(50) })
  let reads = 0
  const p = new UsagePoller((l) => seen.push(l), async () => (reads++, next), () => t)
  const stop = p.start()
  assert.equal((seen[0] as { unknown: boolean }).unknown, true)
  await p.refresh()
  assert.equal((seen[1] as { percentLeft: number }).percentLeft, 50)
  next = null
  t += 30_000
  await p.refresh(60_000)
  assert.equal(reads, 1)
  t += 60_000
  await p.refresh(60_000)
  assert.equal(reads, 2)
  assert.equal(seen.length, 2)
  stop()
})

test('the refill caption never repeats the word', async () => {
  const { refillTime } = await import('../../src/renderer/areas/rest/format')
  assert.equal(refillTime('Refills Wednesday 15:00'), 'Wednesday 15:00')
  assert.equal(refillTime('refills at 16:40'), '16:40')
})
