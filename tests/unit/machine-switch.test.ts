import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { areas } from '../../src/data/areas'
import { SourceError } from '../../src/data/source'
import { AppState } from '../../src/data/squad/appstate'
import { checkServer, COPY_NAME, Machines, USER, withRemote } from '../../src/data/squad/machine'
import { buildSnapshot } from '../../src/data/squad/map'
import { SquadSource } from '../../src/data/squad/SquadSource'
import { makeSquad, type Exec } from '../../src/data/squad/runner'
import type { Op } from '../../src/shared/contract'
import { BASE_ENV, input, raw } from './world'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const failure = (code: number | string, stderr: string) => Object.assign(new Error(stderr), { code, stdout: '', stderr, timedOut: false })
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-switch-'))

const OWNER = `apiVersion: squad/v1
kind: Machine
metadata:
  name: mac
spec:
  workers:
    max: 6
  chief:
    enabled: true
`

interface Call {
  args: string[]
  machine: string | undefined
}

interface World {
  dir: string
  data: string
  owner: string
  calls: Call[]
  mode: { down: boolean; old: boolean; nullLeads: boolean }
  exec: Exec
  open(): SquadSource
  after(): Call[]
}

const world = (ownerText: string | null = OWNER): World => {
  const dir = tmp()
  const data = path.join(dir, 'data')
  const home = path.join(dir, 'home')
  const owner = path.join(home, 'machine.yaml')
  fs.mkdirSync(path.join(dir, '.claude', 'squad', 'app'), { recursive: true })
  fs.mkdirSync(data)
  fs.mkdirSync(home)
  if (ownerText !== null) fs.writeFileSync(owner, ownerText)
  const calls: Call[] = []
  const mode = { down: false, old: false, nullLeads: false }
  const exec: Exec = async (_file, args, opts) => {
    const machine = opts.env.SQUAD_MACHINE
    calls.push({ args, machine })
    if (args[0] === 'remote') {
      if (mode.old) throw failure(2, 'usage: squad lease <project> <key> | ...')
      if (!machine) return { stdout: JSON.stringify({ remote: false, host: null, user: null, port: null, identity: '/k', paired: true }), stderr: '' }
      const text = fs.readFileSync(machine, 'utf8')
      const host = /host: "([^"]+)"/.exec(text)?.[1]
      const user = /user: "([^"]+)"/.exec(text)?.[1]
      return { stdout: JSON.stringify({ remote: true, host, user, port: null, identity: '/k', paired: true }), stderr: '' }
    }
    if (args[0] === 'snapshot') {
      if (machine && mode.down) throw failure(255, 'squad: could not reach srv.example.net over ssh; use squad --local <command> to work on this machine')
      const r = raw()
      if (machine) r.leads = r.leads.filter((l: any) => l.project === 'app')
      if (mode.nullLeads) r.leads = r.leads.map((l: any) => ({ ...l, alive: null, since: null, session: 'abc' }))
      return { stdout: JSON.stringify(r), stderr: '' }
    }
    throw failure(1, 'no')
  }
  const w: World = {
    dir,
    data,
    owner,
    calls,
    mode,
    exec,
    open: () => new SquadSource(areas, { root: dir, userData: data, exec, machineFile: owner, pollMs: 3_600_000, detectMs: 3_600_000 }),
    after: () => calls.splice(0),
  }
  return w
}

const copyOf = (w: World) => path.join(w.data, COPY_NAME)

test('withRemote edits the spec of real-shaped machine files and nothing else', () => {
  const block = (p: string) => `${p}remote:\n${p}  host: "h.example.net"\n${p}  user: "squad"\n`
  assert.equal(withRemote(OWNER, 'h.example.net', 'squad'), OWNER + block('  '))

  const withBlock = `apiVersion: squad/v1
kind: Machine
metadata:
  name: mac
spec:
  workers:
    max: 6
  remote:
    host: old.example.net
    user: old
    port: 2222
    identity: ~/.config/squad/device_ed25519
  chief:
    enabled: true
`
  assert.equal(
    withRemote(withBlock, 'h.example.net', 'squad'),
    `apiVersion: squad/v1\nkind: Machine\nmetadata:\n  name: mac\nspec:\n  workers:\n    max: 6\n  chief:\n    enabled: true\n${block('  ')}`,
  )

  const commented = `# my machine
apiVersion: squad/v1
kind: Machine
metadata:
  name: mac   # the name
spec:   # settings
  # how many workers
  workers:
    max: 6   # six

  remote:  # was here
    host: old
  # chief next
  chief:
    enabled: true
# end of file
`
  const out = withRemote(commented, 'h.example.net', 'squad')
  assert.equal(
    out,
    `# my machine\napiVersion: squad/v1\nkind: Machine\nmetadata:\n  name: mac   # the name\nspec:   # settings\n  # how many workers\n  workers:\n    max: 6   # six\n\n  # chief next\n  chief:\n    enabled: true\n${block('  ')}# end of file\n`,
  )

  assert.equal(withRemote('apiVersion: squad/v1\nkind: Machine\nmetadata:\n  name: mac\n', 'h', 'u'), 'apiVersion: squad/v1\nkind: Machine\nmetadata:\n  name: mac\nspec:\n  remote:\n    host: "h"\n    user: "u"\n')
  assert.equal(withRemote('', 'h', 'u'), 'spec:\n  remote:\n    host: "h"\n    user: "u"\n')
  assert.equal(withRemote('kind: Machine\nspec: {}\n', 'h', 'u'), 'kind: Machine\nspec:\n  remote:\n    host: "h"\n    user: "u"\n')
  assert.equal(withRemote('kind: Machine\nspec:\n', 'h', 'u'), 'kind: Machine\nspec:\n  remote:\n    host: "h"\n    user: "u"\n')

  const four = 'kind: Machine\nspec:\n    workers:\n        max: 6\n    remote:\n        host: a\n'
  assert.equal(withRemote(four, 'h', 'u'), 'kind: Machine\nspec:\n    workers:\n        max: 6\n    remote:\n      host: "h"\n      user: "u"\n')

  const crlf = OWNER.replace(/\n/g, '\r\n')
  assert.equal(withRemote(crlf, 'h', 'u'), (OWNER + '  remote:\n    host: "h"\n    user: "u"\n').replace(/\n/g, '\r\n'))

  assert.throws(() => withRemote('kind: Machine\nspec: {workers: {max: 2}}\n', 'h', 'u'), (e: SourceError) => e.error.code === 'failed')
  assert.equal(withRemote(withRemote(OWNER, 'a', 'b'), 'h', 'u'), withRemote(OWNER, 'h', 'u'))
})

test('hostile hosts and users are refused before any write or spawn', async () => {
  const hosts = ['-oProxyCommand=touch /tmp/x', '-h', 'a b', 'a"b', "a'b", 'a\nb', 'x\n  evil: y', 'x: y', '', ' ', '.a', 'a.', 'a;b', '$(id)', 'a`b`', 'a\u0000b', 'a'.repeat(254), 'ho/st', 'a#b', 'user@host', 'ünï.example']
  const users = ['Root', '-x', 'a b', 'root\nx', 'a'.repeat(33), 'a@b', '1abc', 'a"b', 'a:b', 'ro.ot', 'ro/ot']
  const w = world()
  const source = w.open()
  await source.start(() => {})
  w.after()
  const before = fs.readFileSync(path.join(w.data, 'app-state.json'), { flag: 'a+' }).toString()
  for (const host of hosts) {
    await assert.rejects(source.run({ name: 'machine.connect', args: { host, user: 'squad' } }), (e: SourceError) => e.error.code === 'invalid-command', JSON.stringify(host))
  }
  for (const user of users) {
    await assert.rejects(source.run({ name: 'machine.connect', args: { host: 'srv.example.net', user } }), (e: SourceError) => e.error.code === 'invalid-command', JSON.stringify(user))
  }
  assert.equal(w.calls.length, 0)
  assert.equal(fs.existsSync(copyOf(w)), false)
  assert.equal(fs.readFileSync(path.join(w.data, 'app-state.json'), 'utf8'), before)
  assert.equal(fs.readFileSync(w.owner, 'utf8'), OWNER)
  assert.equal(source.snapshot().machine, 'mac')
  source.stop()

  for (const host of ['homelab', 'srv.example.net', '10.0.0.5', 'a_b.example-net', 'x', 'A1'.repeat(100)]) assert.equal(checkServer(host, 'squad').host, host)
  for (const user of ['squad', '_svc', 'a-b_c1', 'a'.repeat(32)]) assert.equal(checkServer('h', user).user, user)
})

test('without a user the login name of this Mac is used', () => {
  const login = os.userInfo().username
  if (!USER.test(login)) return
  assert.deepEqual(checkServer('srv.example.net'), { id: `${login}@srv.example.net`, host: 'srv.example.net', user: login })
  assert.equal(checkServer('srv.example.net', '').user, login)
})

test('connect: every squad call carries the copy, switching back removes it, the owner file never changes', async () => {
  const w = world()
  const ownerBytes = fs.readFileSync(w.owner)
  const source = w.open()
  const ops: Op[] = []
  const first = await source.start((o) => void ops.push(...o))
  assert.ok(w.calls.length > 0)
  assert.ok(w.calls.every((c) => c.machine === undefined))
  assert.equal(fs.existsSync(copyOf(w)), false)
  assert.deepEqual(Object.keys(first.machines), ['mac'])
  assert.ok('web' in first.projects)

  w.after()
  ops.length = 0
  await source.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } })
  const calls = w.after()
  assert.ok(calls.length >= 2)
  assert.ok(calls.every((c) => c.machine === copyOf(w)))
  assert.ok(calls.some((c) => c.args.join(' ') === 'remote --json'))
  assert.ok(calls.some((c) => c.args[0] === 'snapshot'))
  assert.equal(fs.readFileSync(copyOf(w), 'utf8'), OWNER + '  remote:\n    host: "srv.example.net"\n    user: "squad"\n')
  assert.equal(fs.statSync(copyOf(w)).mode & 0o777, 0o600)
  assert.deepEqual(fs.readFileSync(w.owner), ownerBytes)
  assert.deepEqual(fs.readdirSync(w.data).sort(), ['app-state.json', COPY_NAME])

  const snap = source.snapshot()
  assert.equal(snap.machine, 'squad@srv.example.net')
  assert.equal(snap.machines['squad@srv.example.net'].name, 'srv.example.net')
  assert.equal(snap.machines['squad@srv.example.net'].kind, 'server')
  assert.equal(snap.machines['squad@srv.example.net'].current, true)
  assert.equal(snap.machines.mac.current, false)
  assert.deepEqual(snap.settings.remote, { on: true, host: 'srv.example.net', user: 'squad', paired: true, offline: false })
  assert.equal('web' in snap.projects, false)
  assert.ok(ops.some((o) => o.d === 1 && o.p.join('.') === 'projects.web'))

  await source.run({ name: 'lead.stop', args: { project: 'app' } }).catch(() => undefined)
  assert.ok(w.after().every((c) => c.machine === copyOf(w)))

  await source.run({ name: 'machine.switch', args: { id: 'mac' } })
  const back = w.after()
  assert.ok(back.length >= 2)
  assert.ok(back.every((c) => c.machine === undefined))
  assert.ok(back.some((c) => c.args.join(' ') === 'remote --json'))
  const local = source.snapshot()
  assert.equal(local.machine, 'mac')
  assert.equal(local.settings.remote, undefined)
  assert.ok('web' in local.projects)
  assert.equal(local.machines.mac.current, true)
  assert.deepEqual(fs.readFileSync(w.owner), ownerBytes)

  await source.run({ name: 'machine.switch', args: { id: 'squad@srv.example.net' } })
  assert.ok(w.after().every((c) => c.machine === copyOf(w)))
  assert.equal(source.snapshot().machine, 'squad@srv.example.net')
  source.stop()
})

test('the choice survives a restart and is applied before the first squad call', async () => {
  const w = world()
  const a = w.open()
  await a.start(() => {})
  await a.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } })
  a.stop()
  w.after()
  fs.writeFileSync(w.owner, OWNER.replace('max: 6', 'max: 4'))
  const b = w.open()
  const snap = await b.start(() => {})
  const calls = w.after()
  assert.equal(calls[0].args.join(' '), 'remote --json')
  assert.equal(calls[0].machine, copyOf(w))
  assert.ok(calls.every((c) => c.machine === copyOf(w)))
  assert.match(fs.readFileSync(copyOf(w), 'utf8'), /max: 4/)
  assert.equal(snap.machine, 'squad@srv.example.net')
  assert.equal(snap.settings.remote?.on, true)
  assert.deepEqual(Object.keys(snap.machines).sort(), ['mac', 'squad@srv.example.net'])
  await b.run({ name: 'machine.switch', args: { id: 'mac' } })
  b.stop()
  w.after()
  const c = w.open()
  await c.start(() => {})
  assert.ok(w.after().every((x) => x.machine === undefined))
  assert.equal(c.snapshot().machine, 'mac')
  assert.deepEqual(Object.keys(c.snapshot().machines).sort(), ['mac', 'squad@srv.example.net'])
  c.stop()
})

test('a missing owner file starts from a minimal document', async () => {
  const w = world(null)
  const source = w.open()
  await source.start(() => {})
  await source.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } })
  assert.equal(fs.readFileSync(copyOf(w), 'utf8'), 'apiVersion: squad/v1\nkind: Machine\nmetadata:\n  name: mac\nspec:\n  remote:\n    host: "srv.example.net"\n    user: "squad"\n')
  assert.equal(fs.existsSync(w.owner), false)
  source.stop()
})

test('an unreachable server keeps the switch and shows the offline state', async () => {
  const w = world()
  w.mode.down = true
  const source = w.open()
  await source.start(() => {})
  await source.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } })
  const snap = source.snapshot()
  assert.equal(snap.machine, 'squad@srv.example.net')
  assert.equal(snap.settings.remote?.offline, true)
  assert.equal(snap.settings.remote?.on, true)
  assert.deepEqual(Object.keys(snap.projects), [])
  w.mode.down = false
  source.stop()
})

test('a squad that cannot do remote refuses the switch and stays on this Mac', async () => {
  const w = world()
  const source = w.open()
  await source.start(() => {})
  w.mode.old = true
  await assert.rejects(source.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } }), (e: SourceError) => e.error.code === 'failed')
  assert.equal(source.snapshot().machine, 'mac')
  assert.equal(source.snapshot().settings.remote, undefined)
  assert.ok('web' in source.snapshot().projects)
  w.mode.old = false
  w.after()
  await source.run({ name: 'machine.switch', args: { id: 'mac' } })
  assert.ok(w.after().every((c) => c.machine === undefined))
  await assert.rejects(source.run({ name: 'machine.switch', args: { id: 'nope@nowhere' } }), (e: SourceError) => e.error.code === 'not-found')
  source.stop()
})

test('never used: no extra spawn, no machine variable, no file', async () => {
  const w = world()
  const source = w.open()
  const snap = await source.start(() => {})
  await wait(30)
  assert.deepEqual(w.calls.filter((c) => c.args[0] === 'remote').map((c) => c.args.join(' ')), ['remote --json'])
  assert.ok(w.calls.every((c) => c.machine === undefined))
  assert.equal(fs.existsSync(copyOf(w)), false)
  assert.deepEqual(fs.readdirSync(w.data).filter((n) => n !== 'app-state.json'), [])
  assert.deepEqual(Object.keys(snap.machines), ['mac'])
  assert.equal(snap.machine, 'mac')
  source.stop()
})

test('the runner adds the machine variable only when asked, over the agent variable strip', async () => {
  const seen: (string | undefined)[] = []
  const exec: Exec = async (_f, _a, opts) => (seen.push(opts.env.SQUAD_MACHINE), { stdout: '', stderr: '' })
  const base = { ...BASE_ENV, SQUAD_MACHINE: '/agent/own.yaml' }
  await makeSquad('squad', '/r', exec, base)(['status'])
  await makeSquad('squad', '/r', exec, base, () => true, () => '/app/copy.yaml')(['status'])
  await makeSquad('squad', '/r', exec, base, () => true, () => undefined)(['status'])
  assert.deepEqual(seen, [undefined, '/app/copy.yaml', undefined])
})

test('Machines writes the copy atomically with mode 0600 and replaces it on the next switch', () => {
  const dir = tmp()
  const owner = path.join(dir, 'm.yaml')
  fs.writeFileSync(owner, OWNER)
  const m = new Machines(new AppState(dir), dir, owner)
  m.connect(checkServer('a.example.net', 'squad'))
  m.connect(checkServer('b.example.net', 'squad'))
  const file = path.join(dir, COPY_NAME)
  assert.equal(m.path(), file)
  assert.match(fs.readFileSync(file, 'utf8'), /b\.example\.net/)
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /a\.example\.net/)
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), [])
  assert.deepEqual(new AppState(dir).value.servers.map((s) => s.host), ['a.example.net', 'b.example.net'])
  m.use('mac')
  assert.equal(m.path(), undefined)
})

const withLead = (lead: Record<string, unknown>, status?: Record<string, unknown>) => {
  const i = input()
  i.snapshot.leads = i.snapshot.leads.map((l: any) => (l.project === 'app' ? { ...l, ...lead } : l))
  if (status) i.snapshot.projects = i.snapshot.projects.map((p: any) => (p.project === 'app' ? { ...p, status: { ...p.status, lead: status } } : p))
  return i
}
const NULLS = { alive: null, since: null, session: 'abc' }
const stateOf = (i: ReturnType<typeof input>) => buildSnapshot(i, '/root').snap.leads.app.state

test('an all-null lead is unknown in remote mode and unchanged in local mode', () => {
  const nullStatus = { pid: null, status: null, alive: null, login: null, since: null }

  const local = withLead(NULLS, nullStatus)
  assert.equal(stateOf(local), 'stopped')

  const noPrior = withLead(NULLS, nullStatus)
  noPrior.remote = true
  assert.equal(stateOf(noPrior), 'asleep')

  for (const prior of ['working', 'idle', 'waiting', 'asleep'] as const) {
    const i = withLead(NULLS, nullStatus)
    i.remote = true
    i.leadStates = new Map([['app', prior]])
    assert.equal(stateOf(i), prior)
  }

  const wasStopped = withLead(NULLS, nullStatus)
  wasStopped.remote = true
  wasStopped.leadStates = new Map([['app', 'stopped']])
  assert.equal(stateOf(wasStopped), 'asleep')

  const known = withLead({ alive: false, since: null, session: 'abc' }, { pid: null, status: null, alive: false, login: false, since: null })
  known.remote = true
  assert.equal(stateOf(known), 'stopped')

  const partial = withLead(NULLS, { pid: 41, status: 'running', alive: null, login: null, since: null })
  partial.remote = true
  assert.equal(stateOf(partial), 'stopped')

  const noLead = withLead({ alive: null, since: null, session: null })
  noLead.remote = true
  assert.equal(stateOf(noLead), 'stopped')

  const alive = withLead({ alive: true })
  alive.remote = true
  assert.notEqual(stateOf(alive), 'stopped')
})

test('over the source: an unknown lead keeps its state and is never shown as stopped', async () => {
  const w = world()
  const source = w.open()
  await source.start(() => {})
  await source.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } })
  const before = source.snapshot().leads.app.state
  assert.equal(before, 'waiting')
  w.mode.nullLeads = true
  await source.run({ name: 'thread.read', args: { id: 'lead-app' } }).catch(() => undefined)
  assert.equal(source.snapshot().leads.app.state, before)
  source.stop()

  const fresh = world()
  fresh.mode.nullLeads = true
  const other = fresh.open()
  await other.start(() => {})
  await other.run({ name: 'machine.connect', args: { host: 'srv.example.net', user: 'squad' } })
  assert.ok(Object.values(other.snapshot().leads).every((l) => l.state !== 'stopped'))
  assert.equal(other.snapshot().leads.app.state, 'asleep')
  await other.run({ name: 'machine.switch', args: { id: 'mac' } })
  assert.equal(other.snapshot().leads.app.state, 'stopped')
  other.stop()
})
