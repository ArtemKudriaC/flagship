import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'
import { areas } from '../../src/data/areas'
import { FakeSource } from '../../src/data/fake/FakeSource'
import { SourceError } from '../../src/data/source'
import { SquadSource } from '../../src/data/squad/SquadSource'
import { deviceName, detectRemote } from '../../src/data/squad/remote'
import { makeSquad, type Exec } from '../../src/data/squad/runner'
import type { Op } from '../../src/shared/contract'
import { BASE_ENV, raw, stub } from './world'

const IDENTITY = '/Users/someone/.config/squad/device_ed25519'
const ON = { remote: true, host: 'squad.example.net', user: 'squad', port: null, identity: IDENTITY, paired: true }
const OFF = { remote: false, host: null, user: null, port: null, identity: IDENTITY, paired: true }

const failure = (code: number | string, stderr: string, stdout = '') => Object.assign(new Error(stderr), { code, stdout, stderr, timedOut: false })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms
  while (!check() && Date.now() < end) await wait(5)
  assert.ok(check(), 'condition not reached in time')
}

type Reply = (args: string[]) => Promise<string> | string

const detecting = (reply: Reply) => makeSquad('squad', '/root', async (_f, args) => ({ stdout: await reply(args), stderr: '' }), BASE_ENV)

test('detection reads squad remote --json: on, off, an old squad, an invalid config', async () => {
  assert.deepEqual(await detectRemote(detecting(() => JSON.stringify(ON))), { on: true, host: 'squad.example.net', user: 'squad', paired: true, offline: false })
  assert.deepEqual(await detectRemote(detecting(() => JSON.stringify({ ...ON, paired: false }))), { on: true, host: 'squad.example.net', user: 'squad', paired: false, offline: false })
  assert.equal((await detectRemote(detecting(() => JSON.stringify(OFF))))?.on, false)

  const old = makeSquad('squad', '/root', async () => { throw failure(2, 'usage: squad lease <project> <key> | ...') }, BASE_ENV)
  assert.equal((await detectRemote(old))?.on, false)
  const generic = makeSquad('squad', '/root', async () => { throw failure(2, 'usage: squad <command>') }, BASE_ENV)
  assert.equal((await detectRemote(generic))?.on, false)
  const invalid = makeSquad('squad', '/root', async () => { throw failure(1, 'machine.yaml:4: spec.remote.port must be a number') }, BASE_ENV)
  assert.equal((await detectRemote(invalid))?.on, false)

  const gone = makeSquad('squad', '/root', async () => { throw failure('ENOENT', '') }, BASE_ENV)
  assert.equal(await detectRemote(gone), null)
})

test('detection asks for exactly squad remote --json and nothing else', async () => {
  const seen: string[][] = []
  await detectRemote(detecting((args) => (seen.push(args), JSON.stringify(OFF))))
  assert.deepEqual(seen, [['remote', '--json']])
})

test('an unreachable server and a command that is not served remotely become typed errors', async () => {
  const down = makeSquad('squad', '/root', async () => {
    throw failure(255, 'ssh: connect to host squad.example.net port 22: Operation timed out\nsquad: could not reach squad.example.net over ssh; use squad --local <command> to work on this machine')
  }, BASE_ENV)
  await assert.rejects(down(['snapshot', '--json']), (e: SourceError) => e.error.code === 'unreachable' && e.error.message === 'Cannot reach squad.example.net. Check the connection and try again.')

  const refused = makeSquad('squad', '/root', async () => {
    throw failure(1, 'squad: watch runs on the server; this machine forwards to squad.example.net. Run it there, or use squad --local watch to run it here')
  }, BASE_ENV)
  await assert.rejects(refused(['watch']), (e: SourceError) => e.error.code === 'not-served-remotely' && e.error.message === 'This runs on the server and is not available from this Mac.')

  const plain255 = makeSquad('squad', '/root', async () => { throw failure(255, 'something else') }, BASE_ENV)
  await assert.rejects(plain255(['status']), (e: SourceError) => e.error.code === 'failed')
  const plain1 = makeSquad('squad', '/root', async () => { throw failure(1, 'squad: card: no such card') }, BASE_ENV)
  await assert.rejects(plain1(['card', 'list']), (e: SourceError) => e.error.code === 'failed')
})

test('an attachment is refused in remote mode before anything is spawned', async () => {
  const s = stub(() => '{}', true)
  await assert.rejects(
    s.run({ name: 'thread.post', args: { thread: 'lead-app', text: 'see', attachments: [{ path: '/tmp/a.png' }] } }),
    (e: SourceError) => e.error.code === 'not-served-remotely',
  )
  await assert.rejects(s.run({ name: 'lead.tell', args: { project: 'app', text: 'see', attachments: [{ path: '/tmp/a.png' }] } }), (e: SourceError) => e.error.code === 'not-served-remotely')
  assert.equal(s.squad.length, 0)
  assert.equal(s.other.length, 0)
  await s.run({ name: 'thread.post', args: { thread: 'lead-app', text: 'plain' } })
  assert.deepEqual(s.squad.map((c) => c.args), [['post', 'app', 't1', 'plain']])
})

test('local file actions are refused in remote mode without touching the machine', async () => {
  const s = stub(() => '{}', true)
  for (const cmd of [
    { name: 'attachment.open', args: { thread: 'app~t1', id: 'shot.png' } },
    { name: 'project.inspect', args: { path: '/tmp' } },
    { name: 'project.add', args: { path: '/tmp/work/perlina' } },
  ] as const) await assert.rejects(s.run(cmd), (e: SourceError) => e.error.code === 'not-served-remotely')
  assert.equal(s.squad.length + s.other.length + s.opened.length, 0)
})

test('the device name is cut down to what squad accepts', () => {
  const ok = /^[a-z0-9][a-z0-9-]{0,31}$/
  for (const [given, want] of [['--json', 'json'], ['My MacBook Pro', 'my-macbook-pro'], ['Artem\'s "Mac"', 'artem-s-mac'], ['a'.repeat(40), 'a'.repeat(32)], ['', 'this-mac'], ['   ', 'this-mac'], ['---', 'this-mac'], ['日本', 'this-mac'], ['x'.repeat(31) + ' y', 'x'.repeat(31)], [`a;rm -rf /`, 'a-rm-rf']] as const) {
    assert.equal(deviceName(given), want, given)
    assert.match(deviceName(given), ok)
  }
  assert.equal(deviceName(undefined), 'this-mac')
})

test('remote.pair runs squad pair with a safe name and keeps the command for the screen', async () => {
  const s = stub((args) => JSON.stringify({ name: args[1], publicKey: 'ssh-ed25519 AAAA', command: `squad devices add ${args[1]} ssh-ed25519 AAAA` }), true)
  s.ctx.snap.settings.remote = { on: true, host: 'h', user: 'u', paired: false, offline: false }
  for (const name of ['--json', 'Artem\'s "Mac"', 'a b']) await s.run({ name: 'remote.pair', args: { name } })
  assert.deepEqual(s.squad.map((c) => c.args), [['pair', 'json', '--json'], ['pair', 'artem-s-mac', '--json'], ['pair', 'a-b', '--json']])
  assert.equal(s.ctx.snap.settings.remote.pairCommand, 'squad devices add a-b ssh-ed25519 AAAA')
  assert.ok(s.squad.every((c) => c.opts.env.CLAUDECODE === undefined))
})

test('remote.pair refuses a bad answer and does nothing when remote is off', async () => {
  const bad = stub(() => JSON.stringify({ command: 'line one\nline two' }), true)
  bad.ctx.snap.settings.remote = { on: true, host: 'h', user: 'u', paired: false, offline: false }
  await assert.rejects(bad.run({ name: 'remote.pair', args: { name: 'mac' } }), (e: SourceError) => e.error.code === 'failed')
  assert.equal(bad.ctx.snap.settings.remote.pairCommand, undefined)
  const off = stub(() => '{}')
  await assert.rejects(off.run({ name: 'remote.pair', args: { name: 'mac' } }), (e: SourceError) => e.error.code === 'invalid-command')
  assert.equal(off.squad.length, 0)
})

interface World {
  calls: string[][]
  mode: { remote: object; snapshotDown: boolean; snapshotMs: number; active: number; peak: number }
  exec: Exec
  dir: string
}

const world = (remote: object | 'old'): World => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-remote-'))
  fs.mkdirSync(path.join(dir, '.claude', 'squad', 'app'), { recursive: true })
  const mode = { remote: remote as object, snapshotDown: false, snapshotMs: 0, active: 0, peak: 0 }
  const calls: string[][] = []
  const exec: Exec = async (_file, args) => {
    calls.push(args)
    if (args[0] === 'remote') {
      if (mode.remote === ('old' as unknown)) throw failure(2, 'usage: squad lease <project> <key> | ...')
      return { stdout: JSON.stringify(mode.remote), stderr: '' }
    }
    if (args[0] === 'snapshot') {
      mode.active++
      mode.peak = Math.max(mode.peak, mode.active)
      try {
        if (mode.snapshotMs) await wait(mode.snapshotMs)
        if (mode.snapshotDown) throw failure(255, 'squad: could not reach squad.example.net over ssh; use squad --local <command> to work on this machine')
        return { stdout: JSON.stringify(raw()), stderr: '' }
      } finally {
        mode.active--
      }
    }
    throw failure(1, 'no')
  }
  return { calls, mode, exec, dir }
}

const open = (w: World, extra: { pollMs?: number; detectMs?: number } = {}) => new SquadSource(areas, { root: w.dir, userData: w.dir, exec: w.exec, ...extra })
const snapshots = (w: World) => w.calls.filter((a) => a[0] === 'snapshot').length

test('remote on: the snapshot says so, never carries the identity, and nothing is watched', async () => {
  const watch = mock.method(fs, 'watch')
  try {
    const w = world(ON)
    const source = open(w)
    const first = await source.start(() => {})
    assert.deepEqual(first.settings.remote, { on: true, host: 'squad.example.net', user: 'squad', paired: true, offline: false })
    assert.equal(JSON.stringify(source.snapshot()).includes('device_ed25519'), false)
    assert.equal(JSON.stringify(source.snapshot()).includes(IDENTITY), false)
    assert.equal(watch.mock.callCount(), 0)
    assert.equal(first.projects.app.path, '')
    source.stop()
  } finally {
    watch.mock.restore()
  }
})

test('remote off: the local folder is watched, no polling happens and the only extra spawn is squad remote --json', async () => {
  const watch = mock.method(fs, 'watch')
  try {
    const off = world(OFF)
    const a = open(off, { pollMs: 10, detectMs: 3_600_000 })
    const first = await a.start(() => {})
    await wait(150)
    assert.equal(watch.mock.callCount(), 1)
    assert.equal(first.settings.remote, undefined)
    assert.equal(a.snapshot().settings.remote, undefined)
    const offCalls = off.calls.map((c) => c.join(' '))
    assert.equal(offCalls.filter((c) => c === 'remote --json').length, 1)
    assert.equal(snapshots(off), 1)
    a.stop()

    const old = world('old')
    const b = open(old, { pollMs: 10, detectMs: 3_600_000 })
    await b.start(() => {})
    await wait(150)
    const oldCalls = old.calls.map((c) => c.join(' '))
    assert.deepEqual(oldCalls.filter((c) => c !== 'remote --json').sort(), offCalls.filter((c) => c !== 'remote --json').sort())
    assert.equal(old.calls.length, off.calls.length)
    assert.equal(b.snapshot().settings.remote, undefined)
    b.stop()
  } finally {
    watch.mock.restore()
  }
})

test('remote on: squad snapshot is polled, and a slow poll is never overlapped by the next', async () => {
  const w = world(ON)
  const source = open(w, { pollMs: 10, detectMs: 3_600_000 })
  await source.start(() => {})
  const base = snapshots(w)
  w.mode.snapshotMs = 60
  await until(() => snapshots(w) >= base + 3, 5000)
  assert.equal(w.mode.peak, 1)
  source.stop()
  const stopped = snapshots(w)
  await wait(200)
  assert.ok(snapshots(w) - stopped <= 1)
})

test('remote on: an unreachable server keeps the last snapshot, marks it offline, and recovers', async () => {
  const w = world(ON)
  const source = open(w, { pollMs: 10, detectMs: 3_600_000 })
  const ops: Op[] = []
  const first = await source.start((o) => void ops.push(...o))
  const cards = Object.keys(first.cards)
  assert.ok(cards.length > 0)
  w.mode.snapshotDown = true
  await until(() => source.snapshot().settings.remote?.offline === true)
  assert.deepEqual(Object.keys(source.snapshot().cards), cards)
  assert.ok(ops.some((o) => o.p.join('.') === 'settings.remote.offline' && o.v === true))
  w.mode.snapshotDown = false
  await until(() => source.snapshot().settings.remote?.offline === false)
  assert.deepEqual(Object.keys(source.snapshot().cards), cards)
  source.stop()
})

test('remote on and unreachable at start: the app starts offline from the saved snapshot', async () => {
  const w = world(ON)
  w.mode.snapshotDown = true
  const saved = open(world(ON))
  const good = await saved.start(() => {})
  saved.stop()
  fs.writeFileSync(path.join(w.dir, 'last-snapshot.json'), JSON.stringify(good))
  const source = open(w, { pollMs: 3_600_000, detectMs: 3_600_000 })
  const first = await source.start(() => {})
  assert.equal(first.settings.remote?.offline, true)
  assert.deepEqual(Object.keys(first.cards), Object.keys(good.cards))
  source.stop()
})

test('detection runs again on its slow interval and follows a change of mode', async () => {
  const watch = mock.method(fs, 'watch')
  try {
    const w = world(OFF)
    const source = open(w, { pollMs: 10, detectMs: 30 })
    await source.start(() => {})
    assert.equal(source.snapshot().settings.remote, undefined)
    w.mode.remote = ON
    await until(() => source.snapshot().settings.remote?.on === true)
    const before = snapshots(w)
    await until(() => snapshots(w) >= before + 2)
    w.mode.remote = OFF
    await until(() => source.snapshot().settings.remote === undefined)
    source.stop()
  } finally {
    watch.mock.restore()
  }
})

test('the fake source can show remote on, not paired, and offline, and pairing gives a command', async () => {
  const repo = path.resolve(import.meta.dirname, '..', '..')
  const fake = (scenario?: string) => new FakeSource({ fixtures: path.join(repo, 'fixtures', 'squad-root'), scenarios: path.join(repo, 'fixtures', 'scenarios'), scenario, areas })
  const base = fake()
  assert.equal((await base.start(() => {})).settings.remote, undefined)
  base.stop()
  const paired = fake('rest-remote')
  assert.deepEqual((await paired.start(() => {})).settings.remote, { on: true, host: 'squad.example.net', user: 'squad', paired: true, offline: false })
  paired.stop()
  const off = fake('rest-remote-offline')
  assert.equal((await off.start(() => {})).settings.remote?.offline, true)
  off.stop()
  const unpaired = fake('rest-remote-unpaired')
  assert.ok(!(await unpaired.start(() => {})).settings.remote?.paired)
  await unpaired.run({ name: 'remote.pair', args: { name: '--json' } })
  const remote = unpaired.snapshot().settings.remote
  assert.equal(remote?.paired, true)
  assert.match(remote?.pairCommand ?? '', /^squad devices add json ssh-ed25519 /)
  unpaired.stop()
})
