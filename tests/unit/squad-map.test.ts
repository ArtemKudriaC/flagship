import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build, input } from './world'
import { buildSnapshot, legacyRaw, modelAlias, modelLabel } from '../../src/data/squad/map'

const { snap, refs } = build()

test('projects and leads: free channels are not projects, archived folders are', () => {
  assert.deepEqual(Object.keys(snap.projects).sort(), ['app', 'old', 'web'])
  assert.equal(snap.projects.old.archived, true)
  const lead = snap.leads.app
  assert.equal(lead.model, 'Opus 5.5')
  assert.equal(lead.effort, 'high')
  assert.equal(lead.state, 'waiting')
  assert.equal(lead.now, 'reading the queue')
  assert.equal(lead.workers.max, 3)
  assert.deepEqual(lead.sources, ['Jira'])
  assert.equal(snap.leads.web.state, 'asleep')
})

test('cards: state, deps, jira, effort, review, archived, key collisions', () => {
  assert.equal(snap.cards.a.state, 'checks')
  assert.equal(snap.cards.a.effort, 'high')
  assert.equal(snap.cards.a.jira, 'APP-1')
  assert.deepEqual(snap.cards.a.sharedFiles, ['src/a.ts', 'src/b.ts'])
  assert.equal(snap.cards.a.body, 'Do alpha.\n')
  assert.equal(snap.cards.a.activity[0].who, 'Worker')
  assert.equal(snap.cards.b.state, 'review')
  assert.equal(snap.cards.b.risk, 'high')
  assert.equal(snap.cards.b.review?.round, 1)
  assert.equal(snap.cards.b.review?.maxRounds, 2)
  assert.equal(snap.cards.b.review?.mr.ci, 'passed')
  assert.equal(snap.cards.b.review?.mr.before, 'https://i/a.png')
  assert.equal(snap.cards.b.review?.comments[0].file, 'src/a.rs:4')
  assert.equal(snap.cards.c.blocker, 'after')
  assert.deepEqual(snap.cards.c.deps, ['a', 'a@web'])
  assert.equal(snap.cards['a@web'].project, 'web')
  assert.equal(snap.cards.z.state, 'archived')
  assert.deepEqual(refs.cards.get('a@web'), { project: 'web', key: 'a' })
  assert.deepEqual(snap.queue.app, ['a', 'b', 'c'])
  assert.equal(snap.cards.a.detail?.held?.kind, 'question')
})

test('asks: queue items and needs-you asks, a stuck item, a secret', () => {
  assert.equal(snap.asks['app:mr-7'].kind, 'approve')
  assert.deepEqual(snap.asks['app:mr-7'].actions, ['approve', 'reject', 'rework', 'defer'])
  assert.equal(snap.asks['app:orphan-c'].kind, 'stuck')
  assert.deepEqual(snap.asks['app:orphan-c'].actions, ['approve', 'reject'])
  assert.equal(snap.asks['app:orphan-c'].card, 'c')
  const q = snap.asks.q1 as typeof snap.asks.q1 & { view?: { secret?: { name: string } } }
  assert.equal(q.kind, 'secret')
  assert.equal(q.view?.secret?.name, 'STRIPE_TEST_KEY')
  assert.deepEqual(q.options, ['test', 'live'])
})

test('threads: the oldest thread is the lead thread, others are topics, a channel is a group', () => {
  assert.equal(snap.threads['lead-app'].kind, 'lead')
  assert.equal(snap.threads['app~t2'].kind, 'topic')
  assert.equal(snap.threads['app~t2'].title, 'VAT questions')
  assert.equal(snap.threads['app~a'], undefined)
  const lead = Object.values(snap.messages['lead-app'])
  assert.deepEqual(lead.map((m) => m.author), ['owner', 'lead:app', 'owner'])
  assert.equal(lead.length, 3)
  assert.deepEqual(lead.map((m) => m.n), [1, 2, 3])
  const att = snap.messages['lead-app']['t1:2'].attachments[0]
  assert.equal(att.kind, 'image')
  assert.equal(att.size, '2 KB')
  assert.equal((att as { path?: string }).path, '/root/.claude/squad/app/threads/t1/shot.png')
  assert.deepEqual(snap.messages['lead-app']['t1:2'].cards, ['a', 'c'])
  const group = snap.threads.team
  assert.equal(group.kind, 'group')
  assert.equal(group.title, 'Team room')
  assert.equal(group.defaultResponder, 'app')
  assert.deepEqual(group.members, ['app', 'web'])
  assert.equal(group.unread, 2)
  assert.equal(Object.keys(snap.messages.team).length, 2)
  assert.deepEqual(refs.threads.get('team')?.all, ['g1', 'g2'])
  assert.equal(snap.threads.oldroom.archived, true)
})

test('chief: conversations split at new-conversation marks, drafts follow their state', () => {
  assert.deepEqual(Object.keys(snap.chief).sort(), ['chief', 'chief-2'])
  const first = snap.chief.chief.messages
  assert.equal(first['t1-q'].author, 'owner')
  assert.equal(first['t1-d1'].draft?.to[0], 'app')
  assert.equal(first['t1-d2'].muted, true)
  assert.match(first['t1-d2'].text, /^Sent to 1 lead at 09:05\.$/)
  assert.equal(first['t1-d3'].text, 'Draft discarded.')
  assert.equal(snap.chief['chief-2'].messages['t2-a'].text, 'same')
})

test('a squad without snapshot still opens: leads and asks only, and the fact is in thisMac.version', () => {
  const old = input()
  old.snapshot = legacyRaw({ machine: { max: 4 }, leads: [{ project: 'app', alive: true, channel: 'project' }] }, [])
  old.legacy = true
  old.cardLists = new Map()
  const { snap: s } = buildSnapshot(old, '/root')
  assert.deepEqual(Object.keys(s.leads), ['app'])
  assert.deepEqual(Object.keys(s.cards), [])
  assert.match(s.settings.thisMac.version, /older squad/)
})

test('model names go to squad as aliases and come back as labels', () => {
  assert.equal(modelAlias('Opus 5.5'), 'opus')
  assert.equal(modelAlias('Sonnet 5.5'), 'sonnet')
  assert.equal(modelLabel('sonnet'), 'Sonnet 5.5')
  assert.equal(modelLabel(null), 'Opus 5.5')
})

test('a project keeps its mark when another project is added before it', () => {
  const first = input()
  first.app.marks = {}
  const a = buildSnapshot(first, '/root')
  assert.equal(a.refs.marksChanged, true)
  const before = { ...a.snap.projects.web.mark }
  const second = input()
  second.app.marks = first.app.marks
  const extra = second.snapshot.leads as { project: string; channel: string }[]
  extra.push({ project: 'aaa', channel: 'project' })
  const b = buildSnapshot(second, '/root')
  assert.deepEqual(b.snap.projects.web.mark, before)
  assert.notDeepEqual(b.snap.projects.aaa.mark, before)
})

test('a lead_thread squad names is the lead chat, and a tell squad already put there shows once', () => {
  const inp = input()
  const rows = (inp.snapshot as unknown as { projects: { project: string; lead_thread?: string }[] }).projects
  rows.find((r) => r.project === 'app')!.lead_thread = 't2'
  inp.threadEvents.set('app/t2', [{ n: 1, ts: '2026-12-10T09:30:00Z', actor: 'owner', type: 'message', thread: 't2', text: 'keep going now', tell: '20261211T100000-1.md' }])
  const { snap: s, refs: r } = buildSnapshot(inp, '/root')
  assert.equal(r.leadThreads.get('app'), 't2')
  assert.equal(s.threads['app~t1'].kind, 'topic')
  assert.deepEqual(Object.values(s.messages['lead-app']).map((m) => m.text), ['keep going now'])
})

test('the thread squad lead-chat returned wins over the snapshot guess', () => {
  const inp = input()
  inp.leadChats = new Map([['app', 't2']])
  const { refs: r } = buildSnapshot(inp, '/root')
  assert.equal(r.leadThreads.get('app'), 't2')
})

test('a worker permission ask is a question with its three buttons, even when it names a key', () => {
  const inp = input()
  const raw = inp.snapshot as unknown as { asks: { project: string; items: object[] }[] }
  raw.asks.push({ project: 'app', items: [{ id: 'q9', kind: 'permission', ts: '2026-12-12T21:00:00Z', project: 'app', card: 'a', question: 'Allow: Bash(echo $GEMINI_API_KEY) in app', options: ['Allow once', 'Always for this project', 'No'], default: 'No', link: '', status: 'open' }] })
  const ask = buildSnapshot(inp, '/root').snap.asks.q9
  assert.equal(ask.kind, 'question')
  assert.deepEqual(ask.options, ['Allow once', 'Always for this project', 'No'])
})

test('a merge request link in the Jira field becomes the card MR, not a Jira key', () => {
  const i = input()
  const list = i.cardLists.get('app')!
  i.cardLists.set('app', list.map((c: any) => (c.key === 'a' ? { ...c, fields: { ...c.fields, jira: 'https://gitlab.com/g/r/-/merge_requests/10' } } : c)))
  const { snap: s } = buildSnapshot(i, '/root')
  assert.equal(s.cards.a.jira, undefined)
  assert.equal(s.cards.a.mr, 'https://gitlab.com/g/r/-/merge_requests/10')
})
