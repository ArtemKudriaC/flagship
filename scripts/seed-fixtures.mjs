import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')
if (fs.existsSync(root) && !process.argv.includes('--force')) {
  console.error('ERROR: fixtures/ already exists and area agents add files there.\nFIX: run with --force only to rebuild the initial seed (it deletes fixtures/).')
  process.exit(1)
}
fs.rmSync(root, { recursive: true, force: true })

const put = (rel, data) => {
  const f = path.join(root, rel)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, JSON.stringify(data, null, 2) + '\n')
}
const lines = (rel, recs) => {
  const f = path.join(root, rel)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, recs.map((r) => JSON.stringify(r)).join('\n') + '\n')
}
const day = '2026-12-11'
const at = (hm) => `${day}T${hm}:00Z`
const R = 'squad-root'

put(`${R}/machine.json`, { id: 'mac' })
put(`${R}/machines/mac.json`, { id: 'mac', name: 'Mac', kind: 'mac', detail: '4 projects, you are looking at it', online: true, current: true })
put(`${R}/machines/homelab.json`, { id: 'homelab', name: 'homelab server', kind: 'server', detail: '2 projects, 3 of 6 workers busy', online: true, current: false })
put(`${R}/limits.json`, {
  percentLeft: 41, state: 'ok', refill: '', startsLeft: 6,
  windows: [{ label: 'Five hours', percentLeft: 62, resets: 'resets 18:00' }, { label: 'Week', percentLeft: 41, resets: 'resets Monday' }],
})
put(`${R}/settings.json`, {
  firstRun: false, archiveAfterDays: 7, thisMac: { name: 'This Mac', workers: 6, version: '0.1.0' },
  links: [{ label: 'Docs', url: 'https://example.invalid/docs' }],
})
put(`${R}/settings/connections/claude.json`, { kind: 'claude', state: 'connected', account: 'artem@example.invalid', required: true })
put(`${R}/settings/connections/github.json`, { kind: 'github', state: 'connected', account: 'ArtemKudriaC', required: false })
put(`${R}/settings/connections/jira.json`, { kind: 'jira', state: 'connected', account: 'example.atlassian.invalid', required: false })
put(`${R}/settings/team/ak.json`, { id: 'ak', name: 'Artem K.', initials: 'AK', role: 'Owner' })
put(`${R}/settings/team/mk.json`, { id: 'mk', name: 'Maria K.', initials: 'MK', role: 'Reviewer' })

const marks = {
  'ai-core': { color: '#1084fe', shape: 'circle' },
  'sermon-clipper': { color: '#ff6700', shape: 'blob' },
  zami: { color: '#00bca6', shape: 'squircle' },
  'ksefdesk-backend': { color: '#9159fe', shape: 'square' },
  'habits-ios': { color: '#e5484d', shape: 'circle' },
}
const leads = {
  'ai-core': { state: 'working', icon: 'working', text: 'Working', now: 'writing SQ-232 from your 12:31 message', running: 2, max: 3 },
  'sermon-clipper': { state: 'waiting', icon: 'approve', text: '1 to approve', now: 'waiting for your approval of SC-55', running: 0, max: 3 },
  zami: { state: 'waiting', icon: 'question', text: '1 question for you', now: 'waiting for a Stripe test key', running: 1, max: 3 },
  'ksefdesk-backend': { state: 'blocked', icon: 'failed', text: 'A check failed', now: 'KSF-72 failed its checks twice', running: 0, max: 3 },
  'habits-ios': { state: 'asleep', icon: 'stopped', text: 'Archived', now: '', running: 0, max: 3 },
}
Object.keys(marks).forEach((id, i) => {
  put(`${R}/projects/${id}/project.json`, {
    id, name: id, mark: marks[id], path: `/Users/me/IdeaProjects/${id}`, archived: id === 'habits-ios', machine: 'mac', order: i,
    plan: { perDay: id === 'ai-core' ? 25 : 8, mainGreen: id !== 'ksefdesk-backend' },
  })
  const l = leads[id]
  put(`${R}/projects/${id}/lead.json`, {
    project: id, model: 'Opus 5.5', effort: 'high', state: l.state, status: { icon: l.icon, text: l.text }, now: l.now,
    workers: { running: l.running, max: l.max }, sources: ['Claude Code', 'GitHub', 'Jira'],
  })
})

const base = (o) => ({
  state: 'queued', blocker: 'ready', risk: 'low', effort: 'medium', deps: [], sharedFiles: [], body: '', checks: [], activity: [], ...o,
})
const cards = {}
const queue = { 'ai-core': [], 'sermon-clipper': [], zami: [], 'ksefdesk-backend': [] }
const add = (c, queued = true) => {
  cards[c.key] = base(c)
  if (queued) queue[c.project].push(c.key)
}

add({ key: 'AIC-409', project: 'ai-core', title: 'Retry runs that fail after making progress', state: 'running', risk: 'medium', jira: 'AIC-409', progress: { label: 'tests 41 of 58', pct: 71 }, worker: 'Worker 1', age: '14m',
  body: '11 of 28 runs today ended as failed after the agent had already made progress. Give such runs one retry, keep the retry limit at 2, and show the count before and after in the next daily report.',
  checks: [
    { text: 'Runs that progressed, then failed, get one retry', state: 'met' },
    { text: 'The retry limit stays 2', state: 'met' },
    { text: 'All tests pass', state: 'partial', note: '41 of 58' },
    { text: 'The next daily report shows before and after', state: 'open' },
    { text: 'The change stays under 150 lines', state: 'open' },
  ],
  activity: [
    { ts: at('07:00'), who: 'Daily job', text: 'filed this card' },
    { ts: at('12:17'), who: 'ai-core lead', text: 'gave it to Worker 1 and started a run' },
    { ts: at('12:24'), who: 'Worker 1', text: 'changed 3 files', code: 'bin/drain +22 -7\nbin/squad-watch +8 -2\ntests/test_retry.py +13' },
  ] }, false)
add({ key: 'AIC-412', project: 'ai-core', title: 'Write the planning-contract bench report', state: 'running', jira: 'AIC-412', progress: { label: 'agent writing', pct: 30 }, worker: 'Worker 3', age: '3m' }, false)
add({ key: 'SQ-229', project: 'ai-core', title: 'Clean up processes a card leaves running', state: 'waiting', risk: 'medium', note: 'changes its own test file', age: '12m', progress: { label: 'Changes its own test file', pct: 100 } }, false)
add({ key: 'SQ-226', project: 'ai-core', title: 'Verdict times out on runs over 2 hours', state: 'failed', risk: 'high', note: 'failed checks twice', age: '1h 08m' }, false)

const heads = [
  ['AIC-418', 'Weekly wiki lint pass', 'AIC-418'],
  ['SQ-231', 'Measure the three new website references'],
  ['AIC-430', 'Nightly bench, 8 cases', 'AIC-430'],
  ['SC-141', 'Chapter markers in exports'],
]
heads.forEach(([key, title, jira]) => add({ key, project: 'ai-core', title, jira, age: '40m' }))
const verbs = ['Tidy', 'Measure', 'Retry', 'Document', 'Split', 'Speed up', 'Check', 'Rename', 'Trim', 'Cover']
const things = ['the drain loop', 'lease timeouts', 'the wiki index', 'bench cases', 'the status page', 'worker logs', 'queue ordering', 'merge checks', 'the report job', 'hook messages']
const gen = (n, make) => Array.from({ length: n }, (_, i) => make(i))
gen(58, (i) => ({ key: `AIC-${500 + i}`, project: 'ai-core', title: `${verbs[i % 10]} ${things[(i * 7) % 10]}`, jira: i % 3 === 0 ? `AIC-${500 + i}` : undefined, age: `${(i % 9) + 1}h` })).forEach((c) => add(c))
const holders = [...Array(12).fill('AIC-409'), ...Array(5).fill('SQ-231'), 'AIC-418', 'AIC-430', 'SC-141', 'AIC-500']
holders.forEach((h, i) => add({ key: `AIC-${600 + i}`, project: 'ai-core', title: `${verbs[(i + 3) % 10]} ${things[(i * 3) % 10]}`, blocker: 'after', deps: [h], age: '2h' }))
for (let i = 0; i < 14; i++) add({ key: `AIC-${700 + i}`, project: 'ai-core', title: `${verbs[(i + 5) % 10]} ${things[(i * 9) % 10]}`, blocker: 'files', sharedFiles: [i < 9 ? 'bin/drain' : 'squad-watch'], age: '3h' })
for (let i = 0; i < 3; i++) add({ key: `AIC-${800 + i}`, project: 'ai-core', title: `${verbs[(i + 1) % 10]} ${things[(i * 4) % 10]}`, blocker: 'limit', age: '4h' })

;[
  ['AIC-405', 'Pin PATH for ksefdesk bench runs', 'PR 262'],
  ['AIC-401', 'Planning contract bench, 8 tasks by 2 arms', 'PR 261'],
  ['AIC-399', 'Daily failure report from score runs', 'PR 259'],
].forEach(([key, title, mr]) => add({ key, project: 'ai-core', title, state: 'done', mr, jira: key, doneAt: at('10:00') }, false))

add({ key: 'SC-55', project: 'sermon-clipper', title: 'Captions in exported clips', state: 'waiting', risk: 'high', note: 'Runs in production', age: '25m', progress: { label: 'Runs in production', pct: 100 } }, false)
add({ key: 'SC-58', project: 'sermon-clipper', title: 'Thumbnails for exported clips', age: '3h' })
add({ key: 'ZM-88', project: 'zami', title: 'Add the VAT line to Polish invoices', state: 'running', risk: 'medium', progress: { label: 'Asks you for a test key', pct: 40 }, worker: 'Worker 2', age: '41m' }, false)
add({ key: 'ZM-86', project: 'zami', title: 'Credit notes for Polish invoices', state: 'review', progress: { label: 'Maria K. reviewing', pct: 30 }, mr: 'MR 58', age: '1d' }, false)
add({ key: 'ZM-85', project: 'zami', title: 'Invoice numbering per year', state: 'done', mr: 'MR 57', doneAt: at('09:00') }, false)
add({ key: 'KSF-77', project: 'ksefdesk-backend', title: 'Renew the KSeF test certificate', effort: 'medium', age: '2h' })
add({ key: 'KSF-74', project: 'ksefdesk-backend', title: 'Retry the KSeF session after a 503', state: 'checks', progress: { label: '5 of 6 checks met', pct: 83 }, age: '1h' }, false)
add({ key: 'KSF-72', project: 'ksefdesk-backend', title: 'Split the KSeF client', state: 'review', risk: 'high', progress: { label: 'Still asks for changes', pct: 100 }, mr: 'MR 41', age: '1d' }, false)
for (const c of Object.values(cards)) put(`${R}/projects/${c.project}/cards/${c.key}.json`, c)
for (const [p, q] of Object.entries(queue)) put(`${R}/projects/${p}/queue.json`, q)

const ask = (o) => ({ options: [], risk: 'low', createdAt: at('12:31'), status: 'open', actions: [], ...o })
lines(`${R}/asks/ai-core.jsonl`, [
  ask({ id: 'ai-core:SQ-229', project: 'ai-core', kind: 'approve', title: 'Clean up processes a card leaves running', detail: 'It changes its own test file, so it waits for you.', card: 'SQ-229', risk: 'medium', actions: ['approve', 'rework', 'reject', 'defer'] }),
  ask({ id: 'ai-core:SQ-226', project: 'ai-core', kind: 'stuck', title: 'Verdict times out on runs over 2 hours', detail: 'Failed checks twice.', card: 'SQ-226', risk: 'high', actions: ['rework', 'reject', 'defer'] }),
])
lines(`${R}/asks/sermon-clipper.jsonl`, [
  ask({ id: 'sermon-clipper:SC-55', project: 'sermon-clipper', kind: 'approve', title: 'Captions in exported clips', detail: 'Runs in production.', card: 'SC-55', risk: 'high', actions: ['approve', 'rework', 'reject', 'defer'] }),
])
lines(`${R}/asks/zami.jsonl`, [
  ask({ id: 'zami:q1', project: 'zami', kind: 'question', title: 'ZM-88 needs a Stripe test key', detail: 'Which Stripe account should the test key come from?', card: 'ZM-88', options: ['Test account', 'Sandbox account'], default: 'Test account' }),
])
lines(`${R}/asks/ksefdesk-backend.jsonl`, [
  ask({ id: 'ksefdesk-backend:KSF-72', project: 'ksefdesk-backend', kind: 'stuck', title: 'Split the KSeF client', detail: 'Still asks for changes after 2 rounds.', card: 'KSF-72', risk: 'high', actions: ['rework', 'reject', 'defer'] }),
])

const thread = (id, o) => put(`${R}/threads/${id}/thread.json`, { id, members: [], archived: false, unread: 0, updatedAt: at('12:41'), ...o })
const msg = (n, ts, author, text, o = {}) => ({ id: `m${n}`, n, ts: at(ts), author, text, attachments: [], cards: [], ...o })
for (const p of ['ai-core', 'sermon-clipper', 'zami', 'ksefdesk-backend']) thread(`lead-${p}`, { kind: 'lead', project: p, title: p })
lines(`${R}/threads/lead-ai-core/messages.jsonl`, [
  msg(1, '11:58', 'owner', 'Report first, the other can wait.'),
  msg(2, '12:28', 'lead:ai-core', 'Moved AIC-412 to the front. It runs now.'),
  msg(3, '12:31', 'lead:ai-core', 'SQ-229 passed. It changes its own test file, so it waits for you.'),
  msg(4, '12:40', 'owner', 'On AIC-409, keep the retry limit at 2.'),
  msg(5, '12:41', 'lead:ai-core', 'Done on AIC-409. The limit stays 2.'),
])
thread('topic-release-plan', { kind: 'topic', project: 'ai-core', title: 'release plan' })
thread('topic-vat', { kind: 'topic', project: 'zami', title: 'VAT questions' })
thread('topic-bench', { kind: 'topic', project: 'ai-core', title: 'bench ideas', archived: false })
thread('group-launch', { kind: 'group', title: 'launch room', members: ['ai-core', 'zami'], defaultResponder: 'ai-core' })
lines(`${R}/threads/group-launch/messages.jsonl`, [msg(1, '09:00', 'owner', '@ai-core what blocks the launch?'), msg(2, '09:02', 'lead:ai-core', 'Two cards: AIC-409 and SQ-229.', { cards: ['AIC-409', 'SQ-229'] })])

put(`${R}/chief/friday-release/conversation.json`, { id: 'friday-release', title: 'Friday release', updatedAt: at('10:12') })
lines(`${R}/chief/friday-release/messages.jsonl`, [
  { id: 'c1', n: 1, ts: at('10:12'), author: 'owner', text: "What still blocks Friday's release?", steps: [], actions: [] },
  { id: 'c2', n: 2, ts: at('10:13'), author: 'chief', text: 'Two cards block it. sermon-clipper and ksefdesk-backend are merged.', steps: ['Read 4 project queues', 'Asked the zami lead'], actions: [{ label: 'Approve', command: 'ask.decide' }] },
])

const issues = [
  ['AIC-431', 'Add a retry summary to the daily report', 'To do', 'Unassigned'],
  ['AIC-432', 'Document the lease format', 'In progress', 'Maria K.'],
  ['KSF-79', 'Fix the cut message on narrow screens', 'To do', 'Unassigned'],
]
for (const [key, title, status, assignee] of issues) {
  put(`${R}/team/jira/${key}.json`, { key, title, status, assignee, project: key.startsWith('KSF') ? 'ksefdesk-backend' : 'ai-core', priority: 'Medium', description: title, comments: [] })
}
put(`${R}/team/mrs/264.json`, { id: '264', project: 'ai-core', title: 'Weekly retry chart', author: 'Artem K.', state: 'open', ci: 'running', review: 'changes', description: 'Adds the weekly retry chart.', comments: [], updatedAt: at('11:00') })
put(`${R}/team/mrs/58.json`, { id: '58', project: 'zami', title: 'Credit notes for Polish invoices', author: 'Artem K.', state: 'open', ci: 'passed', review: 'none', description: 'Adds credit notes.', comments: [], updatedAt: at('10:00') })
put(`${R}/proposals/p1.json`, { id: 'p1', title: 'Retry once when a run fails after progress', why: '11 of 28 runs failed after progress.', evidence: 'AIC-409', status: 'open' })

const scen = path.join(root, 'scenarios')
const keep = ['AIC-409', 'AIC-418', 'SC-55', 'AIC-405']
const wipe = { $set: {} }
put('scenarios/empty.json', { projects: wipe, leads: wipe, cards: wipe, queue: wipe, asks: wipe, threads: wipe, messages: wipe, jira: wipe, mrs: wipe, chief: wipe })
put('scenarios/partial.json', {
  cards: { $set: Object.fromEntries(keep.map((k) => [k, cards[k]])) },
  queue: { $set: { 'ai-core': ['AIC-418'], 'sermon-clipper': [], zami: [], 'ksefdesk-backend': [] } },
  asks: { $set: {} },
})
put('scenarios/first-run.json', { settings: { firstRun: true }, projects: wipe, leads: wipe, cards: wipe, queue: wipe, asks: wipe, threads: wipe, messages: wipe, chief: wipe })
put('scenarios/limit-used.json', { limits: { percentLeft: 0, state: 'used', refill: 'Refills at 18:00', startsLeft: 0 } })
put('scenarios/signin-expired.json', {
  settings: { connections: { github: { state: 'expired' } } },
  leads: { 'ai-core': { state: 'blocked', status: { icon: 'failed', text: 'Sign-in expired' }, now: '' } },
})
const many = {}
const order = []
for (let i = 0; i < 1000; i++) {
  const key = `TC-${String(i).padStart(4, '0')}`
  order.push(key)
  many[key] = base({ key, project: 'ai-core', title: `${verbs[i % 10]} ${things[(i * 7) % 10]} ${i}`, jira: i % 4 === 0 ? key : undefined, age: `${(i % 9) + 1}h` })
}
put('scenarios/thousand-cards.json', { cards: many, queue: { 'ai-core': { $set: order } } })
fs.mkdirSync(scen, { recursive: true })

const files = fs.readdirSync(root, { recursive: true }).filter((f) => fs.statSync(path.join(root, f)).isFile()).length
console.log(`seeded ${files} files under ${root}`)
