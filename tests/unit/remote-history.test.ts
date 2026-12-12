import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { areas } from '../../src/data/areas'
import { SquadSource } from '../../src/data/squad/SquadSource'
import type { Exec } from '../../src/data/squad/runner'
import { raw } from './world'

const ON = { remote: true, host: 'squad.example.net', user: 'squad', port: null, identity: '/x/device_ed25519', paired: true }
const failure = (code: number, stderr: string) => Object.assign(new Error(stderr), { code, stdout: '', stderr, timedOut: false })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms
  while (!check() && Date.now() < end) await wait(5)
  assert.ok(check(), 'condition not reached in time')
}

interface World {
  calls: string[][]
  state: { old: boolean; down: boolean; threads: number; updated: string; events: Record<string, object[]> }
  exec: Exec
  dir: string
}

const world = (): World => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-history-'))
  const calls: string[][] = []
  const state: World['state'] = {
    old: false,
    down: false,
    threads: 0,
    updated: '',
    events: { t1: [{ n: 1, ts: '2026-12-10T09:00:00Z', thread: 't1', actor: 'owner', type: 'message', text: 'server says hello' }] },
  }
  const exec: Exec = async (_file, args) => {
    calls.push(args)
    const out = (v: unknown) => ({ stdout: JSON.stringify(v), stderr: '' })
    if (args[0] === 'remote') return out(ON)
    if (args[0] === 'snapshot') {
      const snap = raw()
      const app = snap.projects.find((p: { project: string }) => p.project === 'app')
      if (state.updated) app.threads[0].updated = state.updated
      for (let i = 0; i < state.threads; i++) app.threads.push({ id: `x${i}`, card: true, title: `extra ${i}`, created: '2026-12-01T00:00:00Z', updated: '2026-12-20T00:00:00Z', unread: 0 })
      return out(snap)
    }
    if (state.down) throw failure(255, 'squad: could not reach squad.example.net over ssh; use squad --local <command> to work on this machine')
    if (state.old && (args[0] === 'history' || args[0] === 'inbox' || args.join(' ').startsWith('chief history'))) {
      throw failure(1, `squad: ${args[0]} runs on the server; this machine forwards to squad.example.net. Run it there, or use squad --local ${args[0]} to run it here`)
    }
    if (args.join(' ').startsWith('chief history')) {
      const since = Number(args[3])
      const turns = [{ id: 't1', ts: '2026-12-11T10:00:00Z', question: 'what next from the server', answer: 'ship it', drafts: [], kind: 'ask' }]
      return out({ turns: turns.filter(() => since < 1), drafts: [], last: 1 })
    }
    if (args[0] === 'inbox') return out(args[1] === 'app' ? [{ file: '20261203T120000-1.md', ts: '2026-12-03T12:00:00Z', read: false, text: 'a tell kept on the server' }] : [])
    if (args[0] === 'history') {
      const all = (state.events[args[2]] ?? []) as { n: number }[]
      const since = Number(args[4])
      return out({ project: args[1], thread: args[2], events: all.filter((e) => e.n > since), last: all.length ? all[all.length - 1].n : 0 })
    }
    throw failure(1, 'no')
  }
  return { calls, state, exec, dir }
}

const open = (w: World, pollMs = 3_600_000) => new SquadSource(areas, { root: w.dir, userData: w.dir, exec: w.exec, pollMs, detectMs: 3_600_000 })
const named = (w: World, name: string) => w.calls.filter((a) => a[0] === name)
const text = (s: SquadSource) => JSON.stringify(s.snapshot())

test('remote: thread events, the chief conversation and tells come through squad', async () => {
  const w = world()
  const source = open(w)
  await source.start(() => {})
  const all = text(source)
  assert.ok(all.includes('server says hello'))
  assert.ok(all.includes('what next from the server'))
  assert.ok(all.includes('a tell kept on the server'))
  assert.deepEqual(named(w, 'history').map((a) => a.slice(1)).sort(), [['app', 'a', '--since', '0', '--json'], ['app', 't1', '--since', '0', '--json'], ['app', 't2', '--since', '0', '--json'], ['team', 'g1', '--since', '0', '--json'], ['team', 'g2', '--since', '0', '--json']].sort())
  assert.ok(named(w, 'inbox').every((a) => a.length === 3 && a[2] === '--json'))
  source.stop()
})

test('remote: a thread is read again only when its row changed, from the last event it has', async () => {
  const w = world()
  const source = open(w, 10)
  await source.start(() => {})
  const first = named(w, 'history').length
  const polls = named(w, 'snapshot').length
  await until(() => named(w, 'snapshot').length >= polls + 3)
  assert.equal(named(w, 'history').length, first)
  w.state.events.t1.push({ n: 2, ts: '2026-12-12T09:00:00Z', thread: 't1', actor: 'lead-app', type: 'message', text: 'a later line' })
  w.state.updated = '2026-12-12T09:00:00Z'
  await until(() => text(source).includes('a later line'))
  assert.deepEqual(named(w, 'history').slice(first).map((a) => a.slice(1)), [['app', 't1', '--since', '1', '--json']])
  assert.equal(text(source).split('server says hello').length, text(source).split('a later line').length)
  assert.equal(w.calls.filter((a) => a.join(' ').startsWith('chief history')).pop()?.[3], '1')
  source.stop()
})

test('remote: a squad without the history command reads no inbox and no thread', async () => {
  const w = world()
  w.state.old = true
  const source = open(w)
  const first = await source.start(() => {})
  assert.ok(Object.keys(first.cards).length > 0)
  assert.equal(named(w, 'inbox').length, 0)
  assert.equal(named(w, 'history').length, 0)
  source.stop()
})

test('remote: many threads are read a batch at a time, chats before card threads, until none is left', async () => {
  const w = world()
  w.state.threads = 40
  const source = open(w, 10)
  await source.start(() => {})
  const first = named(w, 'history')
  assert.equal(first.length, 24)
  for (const chat of ['t1', 't2', 'g1', 'g2']) assert.ok(first.some((a) => a[2] === chat), chat)
  await until(() => named(w, 'history').length === 45)
  await wait(80)
  assert.equal(named(w, 'history').length, 45)
  source.stop()
})

test('remote: the server going away during history marks the app offline and keeps the screen', async () => {
  const w = world()
  w.state.down = true
  const source = open(w)
  const first = await source.start(() => {})
  assert.equal(first.settings.remote?.offline, true)
  assert.ok(Object.keys(first.cards).length > 0)
  source.stop()
})

test('squad lead-chat is asked once per project and names the lead chat; read-only mode never asks', async () => {
  const w = world()
  const base = w.exec
  w.exec = async (file, args, opts) => (args[0] === 'lead-chat' ? (w.calls.push(args), { stdout: JSON.stringify({ project: args[1], thread: 't2', created: false }), stderr: '' }) : base(file, args, opts))
  const source = open(w, 10)
  await source.start(() => {})
  const polls = named(w, 'snapshot').length
  await until(() => named(w, 'snapshot').length >= polls + 3)
  assert.deepEqual(named(w, 'lead-chat').map((a) => a.slice(1)), [['app', '--json'], ['web', '--json']])
  assert.equal(source.snapshot().threads['app~t1']?.kind, 'topic')
  source.stop()
  process.env.FLAGSHIP_READONLY = '1'
  try {
    const r = world()
    const ro = open(r)
    await ro.start(() => {})
    assert.equal(named(r, 'lead-chat').length, 0)
    ro.stop()
  } finally {
    delete process.env.FLAGSHIP_READONLY
  }
})

test('lead.live asks squad lead-live for that project and falls back to idle on an old squad', async () => {
  const w = world()
  const base = w.exec
  w.exec = async (file, args, opts) => (args[0] === 'lead-live' && args[1] === 'app' ? (w.calls.push(args), { stdout: JSON.stringify({ project: 'app', steps: [{ ts: 't', text: 'Running squad status' }], text: 'so far', done: false }), stderr: '' }) : base(file, args, opts))
  const source = open(w)
  await source.start(() => {})
  assert.deepEqual(await source.liveTurn('app'), { steps: [{ ts: 't', text: 'Running squad status' }], text: 'so far', done: false, turn: undefined })
  assert.deepEqual(named(w, 'lead-live').pop(), ['lead-live', 'app', '--json'])
  assert.equal((await source.liveTurn('web')).done, true)
  assert.equal((await source.liveTurn('../x')).done, true)
  source.stop()
})
