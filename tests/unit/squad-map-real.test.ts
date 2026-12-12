import assert from 'node:assert/strict'
import { test } from 'node:test'
import { input } from './world'
import { buildSnapshot, type Raw } from '../../src/data/squad/map'

const T = '2026-12-11T10:00:00Z'

function real() {
  const i = input()
  const row = (i.snapshot.projects as Raw[]).find((p) => p.project === 'app')!
  row.status.threads = row.threads
  delete row.threads
  return { i, row }
}

test('lead replies and the owner desktop session map to the right sides when threads sit under status', () => {
  const { i } = real()
  i.threadEvents.set('app/t1', [
    { n: 1, ts: '2026-12-10T09:00:00Z', actor: 'desktop-44a689', type: 'message', thread: 't1', text: 'from the desktop' },
    { n: 2, ts: '2026-12-10T09:01:00Z', actor: 'lead-app', type: 'message', thread: 't1', text: 'reply' },
  ])
  const { snap } = buildSnapshot(i, '/root')
  const list = Object.values(snap.messages['lead-app'])
  assert.deepEqual(list.map((m) => m.author), ['owner', 'lead:app', 'owner'])
})

test('a told line that is also a posted owner message shows once', () => {
  const { i } = real()
  i.threadEvents.set('app/t1', [{ n: 1, ts: '2026-12-10T09:00:00Z', actor: 'owner', type: 'message', thread: 't1', text: 'keep going' }])
  const { snap } = buildSnapshot(i, '/root')
  assert.equal(Object.values(snap.messages['lead-app']).filter((m) => m.text === 'keep going').length, 1)
})

test('"Need you Needs you:" is said once', () => {
  const { i } = real()
  i.threadEvents.set('app/t1', [{ n: 1, ts: T, actor: 'lead-app', type: 'message', thread: 't1', text: 'Need you Needs you: pick one' }])
  const { snap } = buildSnapshot(i, '/root')
  assert.ok(Object.values(snap.messages['lead-app']).some((m) => m.text === 'Needs you: pick one'))
})

test('card activity is in time order and a failed card the owner merged is done', () => {
  const { i, row } = real()
  row.status.workers.push({ key: 'f', status: 'failed' })
  row.cards.push({ key: 'f', fields: { title: 'Failed then merged' } })
  i.cardLists.get('app')!.push({ key: 'f', archived: false, fields: { title: 'Failed then merged' }, body: '' })
  i.cardEvents.set('app/f', [
    { n: 3, ts: '2026-12-11T09:03:00Z', actor: 'owner', type: 'decision', text: 'merged' },
    { n: 1, ts: '2026-12-11T09:01:00Z', actor: 'worker-f', type: 'summary', text: 'first' },
    { n: 2, ts: '2026-12-11T09:02:00Z', actor: 'worker-f', type: 'outcome', text: 'failed' },
  ])
  const { snap } = buildSnapshot(i, '/root')
  assert.equal(snap.cards.f.state, 'done')
  assert.deepEqual(snap.cards.f.activity.map((a) => a.text), ['first', 'failed', 'merged'])
})

test('done a day comes from the cards merged in the last week, and is 0 with none', () => {
  const { i, row } = real()
  const done = (key: string, finished: string) => {
    row.status.workers.push({ key, status: 'done', finished })
    row.cards.push({ key, fields: { title: key } })
    i.cardLists.get('app')!.push({ key, archived: false, fields: { title: key }, body: '' })
  }
  for (const k of ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10', 'd11', 'd12', 'd13', 'd14']) done(k, '2026-12-10T10:00:00Z')
  done('old', '2026-11-01T10:00:00Z')
  const { snap } = buildSnapshot(i, '/root')
  assert.equal(snap.projects.app.plan.perDay, 2)
  assert.equal(snap.projects.web.plan.perDay, 0)
})

test('a long chief question gets a title cut at a word', () => {
  const { i } = real()
  i.turns[0].question = 'What needs my attention right now across the projects? Be short and name the cards'
  const { snap } = buildSnapshot(i, '/root')
  const title = snap.chief.chief.title
  assert.ok(title.endsWith('…'))
  assert.ok(!/\s…$/.test(title))
  assert.ok(title.length <= 61)
  assert.ok('What needs my attention right now across the projects? Be short and name the cards'.startsWith(title.slice(0, -1)))
})

function withWorker(key: string, worker: Raw) {
  const { i, row } = real()
  row.status.workers.push({ key, ...worker })
  row.cards.push({ key, fields: { title: key } })
  i.cardLists.get('app')!.push({ key, archived: false, fields: { title: key }, body: '' })
  return buildSnapshot(i, '/root').snap.cards[key]
}

test('a cancelled card goes to the archive, unless its merge request still waits in the inbox', () => {
  assert.equal(withWorker('c1', { status: 'cancelled' }).state, 'archived')
  assert.equal(withWorker('c2', { status: 'cancelled', mr_url: 'https://example.com/mr/1' }).state, 'archived')
  assert.equal(withWorker('c3', { status: 'cancelled', mr_url: 'https://github.com/o/r/pull/7' }).state, 'held')
})

test('an orphaned card counts as failed and a stopped one stays held', () => {
  assert.equal(withWorker('o1', { status: 'orphaned' }).state, 'failed')
  assert.equal(withWorker('s1', { status: 'stopped' }).state, 'held')
  assert.equal(withWorker('s2', { status: 'stopped', reason: 'rejected by the owner: closed in the forge', mr_url: 'https://example.com/mr/9' }).state, 'archived')
})

test('a dismissed ask and a queue-position line never reach the inbox', () => {
  const { i } = real()
  i.snapshot.asks = [{ project: 'app', items: [
    { id: 'q-keep', project: 'app', question: 'Which repo?', ts: T, status: 'open' },
    { id: 'q-gone', project: 'app', question: 'Ship it?', ts: T, status: 'open' },
    { id: 'queue:app:b', project: 'app', card: 'b', question: 'waiting b: after: after a, which has not merged (queued)', ts: T, status: 'open' },
    { id: 'queue:app:c', project: 'app', card: 'c', question: 'c lost its worker', ts: T, status: 'open' },
  ] }]
  i.queue = []
  i.app.dismissedAsks = ['q-gone']
  const { snap } = buildSnapshot(i, '/root')
  assert.deepEqual(Object.keys(snap.asks).sort(), ['q-keep', 'queue:app:c'])
})

test('a project whose cards are mostly orphaned has no run history here: they leave the board and the inbox', () => {
  const { i, row } = real()
  const list = i.cardLists.get('app')!
  for (let n = 0; n < 12; n++) {
    const key = `old${n}`
    row.status.workers.push({ key, status: 'orphaned' })
    row.cards.push({ key, fields: { title: key } })
    list.push({ key, archived: false, fields: { title: key }, body: '' })
    i.queue.push({ id: `app:orphan-${key}`, project: 'app', kind: 'stuck', title: `${key} lost its worker`, detail: '', risk: null, created_at: T, actions: ['restart', 'cancel'] })
  }
  row.status.workers = row.status.workers.filter((w: Raw) => w.status === 'orphaned')
  const { snap } = buildSnapshot(i, '/root')
  assert.equal(snap.projects.app.noHistory, true)
  assert.equal(snap.cards.old3.state, 'archived')
  assert.equal(Object.keys(snap.asks).some((k) => k.startsWith('app:orphan-old')), false)
})

test('a few orphaned cards among many are real losses and stay failed', () => {
  assert.equal(withWorker('lost', { status: 'orphaned' }).state, 'failed')
})

test('a chat deleted in the app leaves the snapshot with its messages', () => {
  const { i } = real()
  const before = buildSnapshot(i, '/root').snap
  const id = Object.values(before.threads).find((t) => t.kind !== 'lead')?.id
  if (!id) return
  i.app.deletedThreads = [id]
  const after = buildSnapshot(i, '/root').snap
  assert.equal(after.threads[id], undefined)
  assert.equal(after.messages[id], undefined)
})

test('a dismissed ask comes back when squad raises it again later', () => {
  const { i } = real()
  i.snapshot.asks = [{ project: 'app', items: [{ id: 'q-again', project: 'app', question: 'Ship it?', ts: '2026-03-02T10:00:00Z', status: 'open' }] }]
  i.queue = []
  i.app.dismissedAsks = ['q-again']
  i.app.hiddenAt = { 'ask:q-again': '2026-03-03T10:00:00Z' }
  assert.equal(buildSnapshot(i, '/root').snap.asks['q-again'], undefined)
  i.app.hiddenAt = { 'ask:q-again': '2026-03-01T10:00:00Z' }
  assert.ok(buildSnapshot(i, '/root').snap.asks['q-again'])
})

test('a stuck ask that only starts like a queue line stays in the inbox', () => {
  const { i } = real()
  i.snapshot.asks = [{ project: 'app', items: [{ id: 'queue:app:d', project: 'app', card: 'd', question: 'waiting d: the worker died twice', ts: T, status: 'open' }] }]
  i.queue = []
  assert.ok(buildSnapshot(i, '/root').snap.asks['queue:app:d'])
})

test('ten lost cards beside cards that ran here are real failures, not missing history', () => {
  const { i, row } = real()
  for (let n = 0; n < 12; n++) row.status.workers.push({ key: `lost${n}`, status: 'orphaned', started: T, session: 's' })
  row.status.workers.push({ key: 'ran', status: 'merged' })
  assert.notEqual(buildSnapshot(i, '/root').snap.projects.app.noHistory, true)
})

test('cards that ran on another Mac leave the board even beside cards that ran here', () => {
  const { i, row } = real()
  const list = i.cardLists.get('app')!
  for (let n = 0; n < 12; n++) {
    row.status.workers.push({ key: `far${n}`, status: 'orphaned', started: null, session: null, task_id: null })
    row.cards.push({ key: `far${n}`, fields: { title: `far${n}` } })
    list.push({ key: `far${n}`, archived: false, fields: { title: `far${n}` }, body: '' })
  }
  row.status.workers.push({ key: 'crashed', status: 'orphaned', started: T, session: 's' })
  row.cards.push({ key: 'crashed', fields: { title: 'crashed' } })
  list.push({ key: 'crashed', archived: false, fields: { title: 'crashed' }, body: '' })
  const { snap } = buildSnapshot(i, '/root')
  assert.equal(snap.projects.app.noHistory, true)
  assert.equal(snap.cards.far3.state, 'archived')
  assert.equal(snap.cards.crashed.state, 'failed')
})

test('a deleted chat comes back when someone writes in it afterwards', () => {
  const { i } = real()
  const before = buildSnapshot(i, '/root').snap
  const t = Object.values(before.threads).find((x) => x.kind !== 'lead')
  if (!t) return
  i.app.deletedThreads = [t.id]
  i.app.hiddenAt = { [`thread:${t.id}`]: '2000-01-01T00:00:00Z' }
  assert.ok(buildSnapshot(i, '/root').snap.threads[t.id])
  i.app.hiddenAt = { [`thread:${t.id}`]: '2999-01-01T00:00:00Z' }
  assert.equal(buildSnapshot(i, '/root').snap.threads[t.id], undefined)
})

test('on a machine with no run history, cards that have a file and no record leave the board too', () => {
  const { i, row } = real()
  const list = i.cardLists.get('app')!
  const add = (key: string, status: string) => {
    row.status.workers.push({ key, status, started: null, session: null, task_id: null })
    row.cards.push({ key, fields: { title: key } })
    list.push({ key, archived: false, fields: { title: key }, body: '' })
  }
  for (let n = 0; n < 12; n++) add(`far${n}`, 'orphaned')
  add('norecord', 'waiting')
  assert.equal(buildSnapshot(i, '/root').snap.cards.norecord.state, 'archived')
})

test('with run history here, a card with a file and no record keeps its state', () => {
  const { i, row } = real()
  const list = i.cardLists.get('app')!
  row.status.workers.push({ key: 'norecord', status: 'waiting', started: null, session: null, task_id: null })
  row.cards.push({ key: 'norecord', fields: { title: 'norecord' } })
  list.push({ key: 'norecord', archived: false, fields: { title: 'norecord' }, body: '' })
  assert.equal(buildSnapshot(i, '/root').snap.cards.norecord.state, 'waiting')
})
