import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { area as rest } from '../../src/data/areas/rest'
import { FakeSource } from '../../src/data/fake/FakeSource'
import { hideProjects } from '../../src/data/hidden'
import { areas } from '../../src/data/areas'
import { SquadSource } from '../../src/data/squad/SquadSource'
import { readOnlyError } from '../../src/data/readonly'
import { SourceError, type DataArea } from '../../src/data/source'
import { applyOps } from '../../src/renderer/store'
import { validateCommand, type Command, type Op, type Snapshot } from '../../src/shared/contract'
import { build, raw, stub } from './world'

const withHidden = (ids: string[]): Snapshot => {
  const { snap } = build()
  snap.settings.hiddenProjects = ids
  return hideProjects(snap)
}

const openAsks = (s: Snapshot) => Object.values(s.asks).filter((a) => a.status === 'open').length

test('hiding a project removes it from every part of the snapshot', () => {
  const all = hideProjects(build().snap)
  const s = withHidden(['app'])
  assert.deepEqual(Object.keys(s.projects).sort(), ['old', 'web'])
  assert.deepEqual(Object.keys(s.leads), ['web'])
  assert.equal(Object.values(s.cards).some((c) => c.project === 'app'), false)
  assert.ok(Object.values(all.cards).some((c) => c.project === 'app'))
  assert.equal(s.queue.app, undefined)
  assert.equal(Object.values(s.asks).some((a) => a.project === 'app'), false)
  assert.ok(Object.values(all.asks).some((a) => a.project === 'app'))
  assert.ok(openAsks(all) > openAsks(s))
  assert.equal(Object.values(s.threads).some((t) => t.project === 'app'), false)
  assert.ok(Object.values(all.threads).some((t) => t.project === 'app'))
  for (const id of Object.keys(s.messages)) assert.ok(s.threads[id], `messages of ${id} have a thread`)
  assert.ok(Object.keys(all.messages).some((id) => !s.messages[id]))
})

test('hiding keeps other projects, group chats and their cards, and drops the hidden lead from members', () => {
  const all = hideProjects(build().snap)
  const s = withHidden(['app'])
  assert.deepEqual(s.cards['a@web'], all.cards['a@web'])
  assert.ok(s.threads['lead-web'])
  const group = Object.values(all.threads).find((t) => t.kind === 'group' && t.members.includes('app'))
  assert.ok(group)
  assert.equal(s.threads[group.id].members.includes('app'), false)
  assert.deepEqual(s.threads[group.id].members, group.members.filter((m) => m !== 'app'))
  assert.deepEqual(s.limits, all.limits)
})

test('counters follow: open asks, cards per project, waiting cards', () => {
  const all = hideProjects(build().snap)
  const none = withHidden(['app', 'web'])
  assert.equal(openAsks(none), 0)
  assert.equal(Object.keys(none.cards).length, 0)
  assert.ok(Object.keys(all.cards).length > 0)
  assert.equal(Object.values(none.threads).filter((t) => t.kind === 'lead' || t.kind === 'topic').length, 0)
})

test('settings.projects lists every live project with its state and a hidden flag, even when hidden', () => {
  const s = withHidden(['app'])
  assert.deepEqual(Object.keys(s.settings.projects ?? {}), ['app', 'web'])
  assert.equal(s.settings.projects?.app.hidden, true)
  assert.equal(s.settings.projects?.web.hidden, false)
  assert.equal(s.settings.projects?.app.name, 'app')
  assert.equal(s.settings.projects?.app.state, '3 waiting for you')
  assert.equal(s.settings.projects?.web.state, 'Asleep')
  assert.deepEqual(s.settings.projects?.app.mark, build().snap.projects.app.mark)
  assert.equal(s.settings.projects?.old, undefined)
  assert.equal(withHidden([]).settings.projects?.app.hidden, false)
})

test('project.setVisible writes the hidden ids into app state and is idempotent', async () => {
  const s = stub()
  s.ctx.snap.settings.projects = hideProjects(build().snap).settings.projects
  await s.run({ name: 'project.setVisible', args: { project: 'app', visible: false } })
  await s.run({ name: 'project.setVisible', args: { project: 'app', visible: false } })
  await s.run({ name: 'project.setVisible', args: { project: 'web', visible: false } })
  assert.deepEqual(s.ctx.app.value.hiddenProjects, ['app', 'web'])
  const onDisk = JSON.parse(fs.readFileSync(path.join(s.dir, 'app-state.json'), 'utf8'))
  assert.deepEqual(onDisk.hiddenProjects, ['app', 'web'])
  await s.run({ name: 'project.setVisible', args: { project: 'app', visible: true } })
  assert.deepEqual(s.ctx.app.value.hiddenProjects, ['web'])
  assert.equal(s.squad.length, 0)
  assert.equal(s.other.length, 0)
  await assert.rejects(s.run({ name: 'project.setVisible', args: { project: 'ghost', visible: false } }), (e: unknown) => e instanceof SourceError && e.error.code === 'not-found')
})

test('project.setVisible takes a project and a boolean and is refused in read-only mode', () => {
  assert.equal((validateCommand({ name: 'project.setVisible', args: { project: 'app', visible: 'no' } }) as { code?: string }).code, 'invalid-command')
  assert.equal((validateCommand({ name: 'project.setVisible', args: { project: 'app' } }) as { code?: string }).code, 'invalid-command')
  assert.equal((validateCommand({ name: 'project.setVisible', args: { project: 'app', visible: true } }) as { name?: string }).name, 'project.setVisible')
  assert.equal(readOnlyError({ name: 'project.setVisible', args: { project: 'app', visible: false } } as Command, true)?.code, 'read-only')
})

test('the real source hides a project everywhere and keeps it for Settings, with no squad call', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-hidden-'))
  const calls: string[][] = []
  const exec = async (_file: string, args: string[]) => {
    calls.push(args)
    if (args[0] === 'snapshot') return { stdout: JSON.stringify(raw()), stderr: '' }
    throw Object.assign(new Error('no'), { code: 1, stdout: '', stderr: 'no', timedOut: false })
  }
  const only: DataArea = { name: 'hidden', rules: [], fake: {}, squad: { 'project.setVisible': rest.squad['project.setVisible']! } }
  const source = new SquadSource([only], { root: dir, userData: dir, exec })
  const ops: Op[] = []
  let snap = await source.start((o) => void ops.push(...o))
  assert.ok(snap.projects.app)
  assert.equal(snap.settings.projects?.app.hidden, false)
  const before = calls.length
  await source.run({ name: 'project.setVisible', args: { project: 'app', visible: false } })
  snap = source.snapshot()
  assert.equal(snap.projects.app, undefined)
  assert.equal(snap.leads.app, undefined)
  assert.equal(Object.values(snap.cards).some((c) => c.project === 'app'), false)
  assert.equal(Object.values(snap.asks).some((a) => a.project === 'app'), false)
  assert.equal(snap.settings.projects?.app.hidden, true)
  assert.deepEqual(snap.settings.hiddenProjects, ['app'])
  const sent = calls.slice(before).filter((a) => !['snapshot', 'card', 'show', 'channel', 'queue'].includes(a[0]))
  assert.deepEqual(sent, [])
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'app-state.json'), 'utf8')).hiddenProjects, ['app'])
  const patched = applyOps(build().snap, ops)
  assert.equal(patched.projects.app, undefined)
  assert.equal(patched.settings.projects?.app.hidden, true)
  source.stop()
  const reopened = new SquadSource([only], { root: dir, userData: dir, exec })
  const again = await reopened.start(() => {})
  assert.equal(again.projects.app, undefined)
  assert.equal(again.settings.projects?.app.hidden, true)
  reopened.stop()
})

test('the fake source hides and shows a project and patches the screen to match', async () => {
  const repo = path.resolve(import.meta.dirname, '..', '..')
  const ops: Op[] = []
  const source = new FakeSource({ fixtures: path.join(repo, 'fixtures', 'squad-root'), scenarios: path.join(repo, 'fixtures', 'scenarios'), areas })
  let view = await source.start((o) => void ops.push(...o))
  view = structuredClone(view)
  const ids = Object.keys(view.projects).filter((id) => !view.projects[id].archived)
  assert.ok(ids.length > 1)
  const target = ids[0]
  assert.equal(view.settings.projects?.[target].hidden, false)
  const cardsBefore = Object.values(view.cards).filter((c) => c.project === target).length
  assert.ok(cardsBefore > 0)

  await source.run({ name: 'project.setVisible', args: { project: target, visible: false } })
  view = applyOps(view, ops.splice(0))
  assert.equal(view.projects[target], undefined)
  assert.equal(Object.values(view.cards).some((c) => c.project === target), false)
  assert.equal(Object.values(view.asks).some((a) => a.project === target), false)
  assert.equal(view.settings.projects?.[target].hidden, true)
  assert.deepEqual(JSON.parse(JSON.stringify(source.snapshot())), JSON.parse(JSON.stringify(view)))

  await source.run({ name: 'project.setVisible', args: { project: target, visible: true } })
  view = applyOps(view, ops.splice(0))
  assert.ok(view.projects[target])
  assert.equal(Object.values(view.cards).filter((c) => c.project === target).length, cardsBefore)
  assert.equal(view.settings.projects?.[target].hidden, false)
  assert.deepEqual(JSON.parse(JSON.stringify(source.snapshot())), JSON.parse(JSON.stringify(view)))
  await assert.rejects(source.run({ name: 'project.setVisible', args: { project: 'no-such', visible: false } }), /not found/)
  source.stop()
})
