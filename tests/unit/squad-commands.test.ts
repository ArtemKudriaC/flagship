import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { COMMANDS, SETTING_KEYS, validateCommand, type CommandName } from '../../src/shared/contract'
import { SourceError } from '../../src/data/source'
import { storeJiraToken } from '../../src/data/areas/rest'
import { inspectFolder } from '../../src/data/squad/commands'
import { AGENT_VARIABLES } from '../../src/data/squad/runner'
import { stub } from './world'

interface Case {
  name: CommandName
  args: Record<string, unknown>
  argv: string[][]
  input?: (string | undefined)[]
}

const RID = 'flagship-test-1'

const cases: Case[] = [
  { name: 'lead.start', args: { project: 'app' }, argv: [['start', 'app']] },
  { name: 'lead.stop', args: { project: 'app' }, argv: [['stop', 'app']] },
  { name: 'lead.settings', args: { project: 'app', model: 'Sonnet 5.5', effort: 'low', workers: 4, name: 'The app' }, argv: [['model', 'app', 'sonnet', '--effort', 'low'], ['model', 'app', '--workers', '4'], ['rename', 'app', 'The app']] },
  { name: 'lead.settings', args: { project: 'app', model: 'Opus 5.5', effort: 'high', workers: 3 }, argv: [] },
  { name: 'lead.tell', args: { project: 'app', text: 'keep going' }, argv: [['tell', 'app', '--request-id', RID, 'keep going']] },
  { name: 'lead.tell', args: { project: 'app', text: 'see this', attachments: [{ path: '/tmp/a.png' }] }, argv: [['post', 'app', 't1', 'see this', '--attach', '/tmp/a.png']] },
  { name: 'project.add', args: { path: '/tmp/work/perlina' }, argv: [['start', 'perlina', '--repos', 'perlina']] },
  { name: 'project.add', args: { path: '/tmp/work/perlina', name: 'Perlina Pro' }, argv: [['start', 'perlina-pro', '--repos', 'perlina']] },
  { name: 'project.archive', args: { project: 'app' }, argv: [['archive', 'app']] },
  { name: 'project.unarchive', args: { project: 'old' }, argv: [['unarchive', 'old']] },
  { name: 'card.create', args: { project: 'app', title: 'New one', body: 'Body', effort: 'high', jira: 'ABC-12' }, argv: [['card', 'new', 'app', '--title', 'New one', '--effort', 'high', '--jira', 'ABC-12', '--body-file', '-', '--json']], input: ['Body'] },
  { name: 'card.update', args: { key: 'a@web', title: 'T', effort: 'max', body: 'B' }, argv: [['card', 'edit', 'web', 'a', '--title', 'T', '--effort', 'max', '--body-file', '-', '--json']], input: ['B'] },
  { name: 'card.update', args: { key: 'b', title: 'Only title' }, argv: [['card', 'edit', 'app', 'b', '--title', 'Only title', '--json']], input: [undefined] },
  { name: 'card.delete', args: { key: 'z' }, argv: [['card', 'rm', 'app', 'z', '--json']] },
  { name: 'card.archive', args: { key: 'b' }, argv: [['card', 'archive', 'app', 'b', '--json']] },
  { name: 'card.moveToEnd', args: { key: 'a' }, argv: [['queue', 'move', 'app', 'a', '--after', 'c', '--json']] },
  { name: 'card.moveToEnd', args: { key: 'c' }, argv: [] },
  { name: 'card.reorder', args: { project: 'app', order: ['c', 'b', 'a'] }, argv: [['queue', 'move', 'app', 'c', '--top', '--json'], ['queue', 'move', 'app', 'b', '--after', 'c', '--json']] },
  { name: 'card.setDeps', args: { key: 'c', deps: ['a', 'a@web'] }, argv: [['card', 'edit', 'app', 'c', '--after', 'a,web/a', '--json']] },
  { name: 'card.setDeps', args: { key: 'c', deps: [] }, argv: [['card', 'edit', 'app', 'c', '--after', '', '--json']] },
  { name: 'ask.answer', args: { id: 'q1', text: 'test' }, argv: [['answer', 'q1', 'test', '--via', 'cockpit']] },
  { name: 'ask.decide', args: { id: 'app:mr-7', decision: 'rework', feedback: 'rename it' }, argv: [['decide', '--request-id', RID, 'app:mr-7', 'rework', 'rename it']] },
  { name: 'ask.decide', args: { id: 'app:orphan-c', decision: 'approve' }, argv: [['decide', '--request-id', RID, 'app:orphan-c', 'restart']] },
  { name: 'ask.decide', args: { id: 'app:orphan-c', decision: 'reject' }, argv: [['decide', '--request-id', RID, 'app:orphan-c', 'cancel']] },
  { name: 'thread.post', args: { thread: 'lead-app', text: 'hi' }, argv: [['post', 'app', 't1', 'hi']] },
  { name: 'thread.post', args: { thread: 'app~t2', text: 'VAT', attachments: [{ path: '/tmp/x.pdf' }] }, argv: [['post', 'app', 't2', 'VAT', '--attach', '/tmp/x.pdf']] },
  { name: 'thread.post', args: { thread: 'team', text: 'status?', to: 'web' }, argv: [['post', 'team', 'g2', '@web status?']] },
  { name: 'thread.create', args: { title: 'Launch room', kind: 'group', id: 'launch', defaultResponder: 'app', members: ['app'] }, argv: [['channel', 'launch', '--responder', 'app', 'Launch room'], ['rename', 'launch', 'Launch room']] },
  { name: 'thread.create', args: { title: 'Release notes', kind: 'topic', project: 'app' }, argv: [['post', 'app', '-', 'Release notes']] },
  { name: 'thread.rename', args: { id: 'team', title: 'Team' }, argv: [['rename', 'team', 'Team']] },
  { name: 'thread.archive', args: { id: 'team' }, argv: [['archive', 'team']] },
  { name: 'thread.archive', args: { id: 'app~t2' }, argv: [['resolve', 'app', 't2']] },
  { name: 'thread.restore', args: { id: 'oldroom' }, argv: [['unarchive', 'oldroom']] },
  { name: 'thread.setResponder', args: { id: 'team', project: 'web' }, argv: [['channel', 'team', '--responder', 'web']] },
  { name: 'thread.read', args: { id: 'team' }, argv: [['read', 'team', 'g1'], ['read', 'team', 'g2']] },
  { name: 'thread.read', args: { id: 'lead-app' }, argv: [['read', 'app', 't1']] },
  { name: 'chief.send', args: { conversation: 'chief', id: 'm1', text: 'What blocks Friday?' }, argv: [['chief', 'ask', 'What blocks Friday?', '--json']] },
  { name: 'chief.confirm', args: { conversation: 'chief', draft: 'd1' }, argv: [['chief', 'send', 'd1', '--json']] },
  { name: 'chief.confirm', args: { conversation: 'chief', draft: 'd1', text: 'Ship beta today' }, argv: [['tell', 'app', '--request-id', RID, 'Ship beta today']] },
  { name: 'archive.restore', args: { kind: 'project', id: 'old' }, argv: [['unarchive', 'old']] },
  { name: 'archive.restore', args: { kind: 'thread', id: 'oldroom' }, argv: [['unarchive', 'oldroom']] },
  { name: 'archive.delete', args: { kind: 'card', id: 'z' }, argv: [['card', 'rm', 'app', 'z', '--json']] },
]

for (const c of cases) {
  test(`${c.name} ${JSON.stringify(c.args).slice(0, 60)}`, async () => {
    const s = stub()
    await s.run({ name: c.name, args: c.args })
    assert.deepEqual(s.squad.map((x) => x.args), c.argv)
    if (c.input) assert.deepEqual(s.squad.map((x) => x.opts.input), c.input)
    for (const call of s.squad) {
      for (const k of AGENT_VARIABLES) assert.equal(call.opts.env[k], undefined, `${k} must not reach squad`)
      assert.equal(call.opts.env.SQUAD_ROOT, '/root')
      assert.equal(call.opts.cwd, '/root')
      assert.ok(Array.isArray(call.args))
    }
  })
}

test('jira.sendToWork creates the card through squad card new with the Jira key', async () => {
  const s = stub()
  s.ctx.snap.jira.ABC_1 = { key: 'ABC-1', title: 'Fix login', status: 'To do', assignee: '', project: 'app', priority: 'High', description: 'It fails.', comments: [] }
  s.ctx.snap.jira['ABC-1'] = s.ctx.snap.jira.ABC_1
  await s.run({ name: 'jira.sendToWork', args: { key: 'ABC-1' } })
  assert.deepEqual(s.squad.map((x) => x.args), [['card', 'new', 'app', '--title', 'Fix login', '--key', 'abc-1', '--jira', 'ABC-1', '--body-file', '-', '--json']])
  assert.equal(s.squad[0].opts.input, 'It fails.')
})

const refused: [CommandName, Record<string, unknown>, string][] = [
  ['card.hold', { key: 'a' }, 'missing-squad-command'],
  ['card.release', { key: 'a' }, 'missing-squad-command'],
  ['card.stop', { key: 'a' }, 'missing-squad-command'],
  ['card.restore', { key: 'z' }, 'missing-squad-command'],
  ['card.create', { project: 'app', title: 'x', hold: true }, 'missing-squad-command'],
  ['thread.delete', { id: 'lead-app' }, 'missing-squad-command'],
  ['thread.addLead', { id: 'team', project: 'web' }, 'missing-squad-command'],
  ['thread.rename', { id: 'app~t2', title: 'x' }, 'missing-squad-command'],
  ['thread.restore', { id: 'app~t2' }, 'missing-squad-command'],
  ['lead.settings', { project: 'app', tests: 'npm test' }, 'missing-squad-command'],
  ['settings.set', { key: 'thisMac', value: { workers: 3 } }, 'missing-squad-command'],
  ['archive.restore', { kind: 'card', id: 'z' }, 'missing-squad-command'],
  ['archive.delete', { kind: 'thread', id: 'team' }, 'missing-squad-command'],
  ['machine.switch', { id: 'nobody@nowhere' }, 'not-found'],
  ['machine.connect', { host: '-oProxyCommand=x' }, 'invalid-command'],
  ['card.sendToMachine', { key: 'a', machine: 'box' }, 'only-this-mac'],
  ['team.invite', { name: 'Ann' }, 'failed'],
  ['card.create', { project: 'app', title: 'x', effort: 'huge' }, 'invalid-command'],
  ['card.create', { project: '../etc', title: 'x' }, 'invalid-command'],
  ['card.create', { project: 'app', title: 'x', jira: 'nope' }, 'invalid-command'],
  ['ask.decide', { id: 'app:mr-7', decision: 'merge' }, 'invalid-command'],
  ['card.update', { key: 'a' }, 'invalid-command'],
  ['card.delete', { key: 'nope' }, 'not-found'],
]

for (const [name, args, code] of refused) {
  test(`${name} is refused with ${code} and never reaches squad`, async () => {
    const s = stub()
    await assert.rejects(s.run({ name, args }), (e: unknown) => e instanceof SourceError && e.error.code === code)
    assert.deepEqual(s.squad, [])
  })
}

test('only-this-mac carries exactly the agreed words', async () => {
  const s = stub()
  for (const name of ['card.sendToMachine'] as const) {
    await assert.rejects(s.run({ name, args: { key: 'a', machine: 'x' } }), (e: unknown) => e instanceof SourceError && e.error.message === 'Only this Mac for now')
  }
})

test('a timed out tell is retried once with the same request id', async () => {
  const s = stub()
  let n = 0
  const real = s.ctx.squad
  s.ctx.squad = async (args, opts) => {
    if (++n === 1) throw new SourceError({ code: 'failed', message: 'squad tell took too long' })
    return real(args, opts)
  }
  const first = s.ctx.requestId
  const ids: string[] = []
  s.ctx.requestId = () => {
    const id = first()
    ids.push(id)
    return id
  }
  const { realHandlers } = await import('../../src/data/squad/commands')
  const { areas } = await import('../../src/data/areas')
  await realHandlers(areas).get('lead.tell')!({ project: 'app', text: 'hi' }, s.ctx)
  assert.equal(ids.length, 1)
  assert.deepEqual(s.squad.map((x) => x.args), [['tell', 'app', '--request-id', ids[0], 'hi']])
})

test('app-side commands write the app file, not squad', async () => {
  const s = stub()
  await s.run({ name: 'settings.set', args: { key: 'archiveAfterDays', value: 14 } })
  await s.run({ name: 'settings.set', args: { key: 'pushToPhone', value: true } })
  await s.run({ name: 'proposal.decide', args: { id: 'p1', decision: 'approve' } })
  await s.run({ name: 'chief.discard', args: { conversation: 'chief', draft: 'd1' } })
  await s.run({ name: 'chief.new', args: { id: 'chief-9' } })
  await s.run({ name: 'ask.dismiss', args: { id: 'q1' } })
  await s.run({ name: 'ask.dismiss', args: { id: 'q1' } })
  await s.run({ name: 'thread.delete', args: { id: 'team' } })
  await s.run({ name: 'thread.delete', args: { id: 'team' } })
  assert.deepEqual(s.squad, [])
  const file = JSON.parse(fs.readFileSync(path.join(s.dir, 'app-state.json'), 'utf8'))
  assert.deepEqual(file.dismissedAsks, ['q1'])
  assert.deepEqual(file.deletedThreads, ['team'])
  assert.deepEqual(file.settings, { archiveAfterDays: 14, pushToPhone: true })
  assert.deepEqual(file.proposals, { p1: 'approved' })
  assert.deepEqual(file.discardedDrafts, ['d1'])
  assert.deepEqual(file.chiefStarts, [{ id: 'chief-9', ts: '2026-12-11T12:00:00.000Z' }])
  assert.deepEqual(fs.readdirSync(s.dir).filter((n) => n.endsWith('.tmp')), [])
})

function attachmentWorld(files: Record<string, { body?: string; mode?: number; link?: string }>) {
  const s = stub()
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-att-')))
  const own = path.join(s.dir, 'attachments')
  const attachments: { id: string; name: string; path: string }[] = []
  for (const [rel, f] of Object.entries(files)) {
    const file = rel.startsWith('/') ? rel : path.join(root, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (f.link) fs.symlinkSync(f.link, file)
    else fs.writeFileSync(file, f.body ?? 'x', { mode: f.mode ?? 0o644 })
    attachments.push({ id: rel, name: rel, path: file })
  }
  ;(s.ctx as { root: string }).root = root
  ;(s.ctx as { userData: string }).userData = s.dir
  s.ctx.snap.messages['lead-app'] = { m1: { id: 'm1', attachments } as never }
  return { s, root, own, open: (id: string, save = false) => s.run({ name: 'attachment.open', args: { thread: 'lead-app', id, save } }) }
}

test('attachment.open opens a plain file inside the squad thread folders and saves a copy of it', async () => {
  const w = attachmentWorld({ '.claude/squad/app/threads/t1/shot.png': {} })
  const id = '.claude/squad/app/threads/t1/shot.png'
  await w.open(id)
  await w.open(id, true)
  const file = path.join(w.root, id)
  assert.deepEqual(w.s.opened, [{ file, mode: 'open' }, { file, mode: 'save' }])
  await assert.rejects(w.open('nope.png'), /not found/)
})

test('attachment.open shows risky files in Finder instead of opening them', async () => {
  const w = attachmentWorld({
    '.claude/squad/app/threads/t1/run.command': {},
    '.claude/squad/app/threads/t1/x.sh': {},
    '.claude/squad/app/threads/t1/Tool.app/Contents/MacOS/tool': {},
    '.claude/squad/app/threads/t1/plain.txt': { mode: 0o755 },
    '.claude/squad/app/threads/t1/i.DMG': {},
  })
  for (const a of w.s.ctx.snap.messages['lead-app'].m1.attachments) await w.open(a.id)
  assert.deepEqual(w.s.opened.map((o) => o.mode), ['reveal', 'reveal', 'reveal', 'reveal', 'reveal'])
})

test('attachment.open refuses paths outside the attachment folders, including symlinks out and dot-dot', async () => {
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-out-')))
  fs.writeFileSync(path.join(outside, 'secret.txt'), 's')
  const w = attachmentWorld({
    '.claude/squad/app/threads/t1/link.txt': { link: path.join(outside, 'secret.txt') },
    '.claude/squad/app/state.json': {},
    '.claude/squad/app/cards/a.md': {},
    'notes.txt': {},
  })
  for (const a of w.s.ctx.snap.messages['lead-app'].m1.attachments) {
    await assert.rejects(w.open(a.id), /outside the squad attachment folders/)
    await assert.rejects(w.open(a.id, true), /outside the squad attachment folders/)
  }
  w.s.ctx.snap.messages['lead-app'].m1.attachments.push({ id: 'dd', name: 'dd', path: path.join(w.root, '.claude/squad/app/threads/t1/../../state.json') } as never)
  await assert.rejects(w.open('dd'), /outside the squad attachment folders/)
  assert.deepEqual(w.s.opened, [])
})

test('attachment.open allows files in the app own attachments folder', async () => {
  const s = stub()
  const own = path.join(s.dir, 'attachments')
  fs.mkdirSync(own)
  fs.writeFileSync(path.join(own, 'a.png'), 'x')
  ;(s.ctx as { root: string }).root = '/nowhere'
  ;(s.ctx as { userData: string }).userData = s.dir
  s.ctx.snap.messages['lead-app'] = { m1: { id: 'm1', attachments: [{ id: 'a.png', name: 'a.png', path: path.join(own, 'a.png') }] } as never }
  await s.run({ name: 'attachment.open', args: { thread: 'lead-app', id: 'a.png' } })
  assert.deepEqual(s.opened.map((o) => o.mode), ['open'])
})

test('connection.disconnect removes the Jira token from the Keychain, other kinds say how', async () => {
  const s = stub()
  await s.run({ name: 'connection.disconnect', args: { kind: 'jira' } })
  assert.deepEqual(s.other.map((c) => [c.file, c.args]), [['security', ['delete-generic-password', '-s', 'Flagship', '-a', 'jira-token']]])
  await assert.rejects(s.run({ name: 'connection.disconnect', args: { kind: 'github' } }), /terminal/)
})

test('project.inspect reads the folder: branch, remote, tests, and whether squad knows it', async () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? '/tmp'), 'flagship-folder-'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest' } }))
  const calls: string[][] = []
  const info = await inspectFolder(
    async (_f, args) => {
      calls.push(args)
      return { stdout: args.includes('HEAD') ? 'main\n' : 'git@gitlab.com:team/perlina.git\n', stderr: '' }
    },
    dir,
    { [path.basename(dir).toLowerCase().replace(/[^a-z0-9-]+/g, '-')]: {} as never },
  )
  assert.deepEqual(calls, [['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD'], ['-C', dir, 'remote', 'get-url', 'origin']])
  assert.equal(info.branch, 'main')
  assert.deepEqual(info.remote, { host: 'GitLab', origin: 'team/perlina' })
  assert.equal(info.tests, 'npm test')
  assert.equal(info.known, true)
  await assert.rejects(inspectFolder(async () => ({ stdout: '', stderr: '' }), '/nope/not/here', {}), /not a folder/)
})

test('every Command is covered: argv case, refusal case, or a named app-side or test-only reason', () => {
  const covered = new Set<string>([...cases.map((c) => c.name), ...refused.map((r) => r[0]), 'jira.sendToWork', 'settings.set', 'proposal.decide', 'chief.discard', 'chief.new', 'ask.dismiss', 'attachment.open', 'connection.disconnect', 'project.inspect'])
  const elsewhere: Record<string, string> = {
    'voice.transcribe': 'handled in src/data/index.ts with the local model, not squad',
    'voice.download': 'handled in src/data/index.ts, covered by voice-download.test.ts',
    'voice.cancelDownload': 'handled in src/data/index.ts, covered by voice-download.test.ts',
    'voice.removeModel': 'handled in src/data/index.ts, covered by voice-download.test.ts',
    'chief.loadSettings': 'reads the chief switches, goals and notes, covered by chief-settings.test.ts',
    'chief.setGoals': 'covered by chief-settings.test.ts',
    'chief.clearGoals': 'covered by chief-settings.test.ts',
    'chief.forget': 'covered by chief-settings.test.ts',
    'chief.clearMemory': 'covered by chief-settings.test.ts',
    'project.setVisible': 'app-side list of hidden projects, covered by hidden-projects.test.ts',
    'test.setScenario': 'test only, the real source answers missing-squad-command',
    'remote.pair': 'covered by remote.test.ts',
    'connection.connect': 'app-side probe and Keychain write, covered by the probes in rest.ts',
    'connection.signin': 'app-side probe in rest.ts',
    'limits.refresh': 'app-side usage read in usage.ts, covered by usage.test.ts',
    'secret.store': 'app-side Keychain, then squad answer; covered by inbox-chat.ts',
    'secret.useSaved': 'app-side Keychain check, then squad answer',
    'jira.take': 'app-side Jira REST, team.ts',
    'jira.comment': 'app-side Jira REST',
    'jira.transition': 'app-side Jira REST',
    'jira.assign': 'app-side Jira REST',
    'jira.priority': 'app-side Jira REST',
    'jira.open': 'app-side Jira REST, team.ts, covered by jira-detail.test.ts',
    'attachment.preview': 'handled in src/data/index.ts, covered by attachments.test.ts',
    'lead.live': 'handled in src/data/index.ts, covered by remote-history.test.ts and lead-live.test.ts',
    'lead.interrupt': 'handled in src/data/index.ts by the lead stream, covered by lead-stream.test.ts',
    'jira.attachment': 'handled in src/data/index.ts with the Jira client, covered by jira-attachment.test.ts',
    'mr.approve': 'app-side forge CLI, team.ts',
    'mr.requestChanges': 'app-side forge CLI',
    'mr.merge': 'app-side forge CLI',
    'mr.comment': 'app-side forge CLI',
  }
  const missing = (Object.keys(COMMANDS) as CommandName[]).filter((n) => !covered.has(n) && !(n in elsewhere))
  assert.deepEqual(missing, [])
})

test('connection.connect refuses a Jira token with a control character before anything is spawned', async () => {
  for (const token of ['abc\nadd-generic-password -s x -w y', 'a\rb', 'a\0b', 'a\tb', 'a\u001bb', 'x'.repeat(501)]) {
    const s = stub()
    const v = validateCommand({ name: 'connection.connect', args: { kind: 'jira', token } })
    assert.equal((v as { code?: string }).code, 'invalid-command')
    await assert.rejects(s.run({ name: 'connection.connect', args: { kind: 'jira', token } }), /Jira token/)
    assert.deepEqual(s.other, [])
  }
})

test('storeJiraToken sends one script line on stdin and never the token in argv', async () => {
  const s = stub()
  await storeJiraToken('ab"c\\d', s.ctx.exec)
  assert.equal(s.other.length, 1)
  assert.deepEqual(s.other[0].args, ['-i'])
  assert.equal(s.other[0].opts.input, 'add-generic-password -U -s Flagship -a jira-token -w "ab\\"c\\\\d"\n')
  assert.equal(s.other[0].opts.input?.split('\n').length, 2)
  await assert.rejects(storeJiraToken('a\nb', s.ctx.exec), /control character/)
  assert.equal(s.other.length, 1)
})

const HOSTILE = ['-dash first', '--attach', '--request-id=evil', '--json', 'line one\nsays "hi" and \'quote\'\n--data={"a":1}']
const proof = (t: string) => (t.startsWith('--') ? ` ${t}` : t)

interface Hostile {
  name: CommandName
  args: (t: string) => Record<string, unknown>
  argv: (t: string) => string[][]
  input?: (t: string) => (string | undefined)[]
}

const hostile: Hostile[] = [
  { name: 'lead.tell', args: (t) => ({ project: 'app', text: t }), argv: (t) => [['tell', 'app', '--request-id', RID, t]] },
  { name: 'lead.tell', args: (t) => ({ project: 'app', text: t, thread: 'app~t2' }), argv: (t) => [['post', 'app', 't2', proof(t)]] },
  { name: 'lead.settings', args: (t) => ({ project: 'app', name: t }), argv: (t) => [['rename', 'app', t]] },
  { name: 'card.create', args: (t) => ({ project: 'app', title: t, body: t }), argv: (t) => [['card', 'new', 'app', '--title', t, '--body-file', '-', '--json']], input: (t) => [t] },
  { name: 'card.update', args: (t) => ({ key: 'b', title: t, body: t }), argv: (t) => [['card', 'edit', 'app', 'b', '--title', t, '--body-file', '-', '--json']], input: (t) => [t] },
  { name: 'ask.answer', args: (t) => ({ id: 'q1', text: t }), argv: (t) => [['answer', 'q1', t, '--via', 'cockpit']] },
  { name: 'ask.decide', args: (t) => ({ id: 'app:mr-7', decision: 'rework', feedback: t }), argv: (t) => [['decide', '--request-id', RID, 'app:mr-7', 'rework', proof(t)]] },
  { name: 'thread.post', args: (t) => ({ thread: 'lead-app', text: t }), argv: (t) => [['post', 'app', 't1', proof(t)]] },
  { name: 'thread.post', args: (t) => ({ thread: 'team', text: t, to: 'web' }), argv: (t) => [['post', 'team', 'g2', t.includes('@web') ? proof(t) : proof(`@web ${t}`)]] },
  { name: 'thread.create', args: (t) => ({ title: t, kind: 'topic', project: 'app' }), argv: (t) => [['post', 'app', '-', proof(t)]] },
  { name: 'thread.create', args: (t) => ({ title: t, kind: 'group', id: 'room', defaultResponder: 'app' }), argv: (t) => [['channel', 'room', '--responder', 'app', t.startsWith('-') ? 'room' : t], ['rename', 'room', t]] },
  { name: 'thread.rename', args: (t) => ({ id: 'team', title: t }), argv: (t) => [['rename', 'team', t]] },
  { name: 'chief.send', args: (t) => ({ text: t }), argv: (t) => [['chief', 'ask', proof(t), '--json']] },
  { name: 'chief.confirm', args: (t) => ({ conversation: 'chief', draft: 'd1', text: t }), argv: (t) => [['tell', 'app', '--request-id', RID, t.trim()]] },
  { name: 'jira.sendToWork', args: () => ({ key: 'APP-1', project: 'app' }), argv: () => [['card', 'new', 'app', '--title', 'Jira title', '--key', 'app-1', '--jira', 'APP-1', '--body-file', '-', '--json']], input: () => ['Jira body'] },
]

for (const h of hostile) {
  for (const text of HOSTILE) {
    test(`${h.name} passes ${JSON.stringify(text.slice(0, 22))} to squad as one safe argument`, async () => {
      const s = stub()
      s.ctx.snap.jira['APP-1'] = { key: 'APP-1', title: 'Jira title', description: 'Jira body', project: 'app' } as never
      await s.run({ name: h.name, args: h.args(text) })
      assert.deepEqual(s.squad.map((c) => c.args), h.argv(text))
      if (h.input) assert.deepEqual(s.squad.map((c) => c.opts.input), h.input(text))
    })
  }
}

test('every command that sends free text has a hostile-text case', () => {
  const sends = ['lead.tell', 'lead.settings', 'card.create', 'card.update', 'ask.answer', 'ask.decide', 'thread.post', 'thread.create', 'thread.rename', 'chief.send', 'chief.confirm']
  const have = new Set(hostile.map((h) => h.name))
  for (const n of sends) assert.ok(have.has(n as CommandName), n)
})

const badIds: [CommandName, Record<string, unknown>][] = [
  ['ask.answer', { id: '--via', text: 'x' }],
  ['ask.answer', { id: '-x', text: 'x' }],
  ['ask.answer', { id: 'a b', text: 'x' }],
  ['ask.answer', { id: 'a\nb', text: 'x' }],
  ['ask.decide', { id: '--request-id=x', decision: 'approve' }],
  ['ask.decide', { id: '', decision: 'approve' }],
  ['lead.start', { project: '--json' }],
  ['lead.stop', { project: '-x' }],
  ['lead.tell', { project: '-x', text: 'a' }],
  ['project.archive', { project: '--x' }],
  ['project.unarchive', { project: '-x' }],
  ['card.delete', { key: '--json' }],
  ['card.reorder', { project: 'app', order: ['--top', 'a'] }],
  ['card.setDeps', { key: 'c', deps: ['--json'] }],
  ['thread.setResponder', { id: 'team', project: '--json' }],
  ['thread.create', { title: 'x', kind: 'topic', project: '--x' }],
  ['archive.restore', { kind: 'project', id: '--x' }],
  ['lead.settings', { project: 'app', model: '--workers=9' }],
]

for (const [name, args] of badIds) {
  test(`${name} refuses ${JSON.stringify(Object.values(args)[0])} before it reaches squad`, async () => {
    const s = stub()
    await assert.rejects(s.run({ name, args }), (e: unknown) => e instanceof SourceError && ['invalid-command', 'not-found'].includes(e.error.code))
    assert.deepEqual(s.squad, [])
  })
}

for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'connections', 'nope', '']) {
  test(`settings.set refuses the key ${JSON.stringify(key)} in validation and in the handler`, async () => {
    const v = validateCommand({ name: 'settings.set', args: { key, value: { polluted: true } } })
    assert.equal((v as { code?: string }).code, 'invalid-command')
    const s = stub()
    await assert.rejects(s.run({ name: 'settings.set', args: { key, value: { polluted: true } } }), (e: unknown) => e instanceof SourceError && e.error.code === 'invalid-command')
    assert.equal(({} as Record<string, unknown>).polluted, undefined)
    assert.deepEqual(fs.existsSync(path.join(s.dir, 'app-state.json')), false)
  })
}

test('settings.set accepts every known key', () => {
  for (const key of SETTING_KEYS) assert.equal((validateCommand({ name: 'settings.set', args: { key, value: key === 'voiceLanguage' ? 'auto' : 1 } }) as { name?: string }).name, 'settings.set')
})

test('a question in a new chief conversation registers that conversation before asking', async () => {
  const s = stub()
  await s.run({ name: 'chief.send', args: { conversation: 'chief-new1', id: 'm1', text: 'How many cards wait?' } })
  await s.run({ name: 'chief.send', args: { conversation: 'chief-new1', id: 'm2', text: 'And today?' } })
  await s.run({ name: 'chief.send', args: { conversation: 'chief', id: 'm3', text: 'Old thread' } })
  const file = JSON.parse(fs.readFileSync(path.join(s.dir, 'app-state.json'), 'utf8'))
  assert.deepEqual(file.chiefStarts.map((c: { id: string }) => c.id), ['chief-new1'])
  assert.equal(s.squad.length, 3)
})

test('deleting a card whose stopped run squad still holds ends that run first, then deletes', async () => {
  let refused = false
  const s = stub((args) => {
    if (args[0] === 'card' && args[1] === 'rm' && !refused) {
      refused = true
      throw Object.assign(new Error('exit 1'), { code: 1, stdout: '', stderr: 'squad: card rm: app/z has a worker that is stopped, which can still move; end it first (squad end app z ...)' })
    }
    return '{}'
  })
  await s.run({ name: 'card.delete', args: { key: 'z' } })
  assert.deepEqual(s.squad.map((c) => c.args.slice(0, 4)), [['card', 'rm', 'app', 'z'], ['end', 'app', 'z', 'cancel'], ['card', 'rm', 'app', 'z']])
})

for (const status of ['unmet', 'interrupted']) {
  test(`a card whose run is ${status} is cancelled first, then deleted`, async () => {
    let refused = false
    const s = stub((args) => {
      if (args[0] === 'card' && args[1] === 'rm' && !refused) {
        refused = true
        throw Object.assign(new Error('exit 1'), { code: 1, stdout: '', stderr: `squad: card rm: app/z has a worker that is ${status}, which can still move; end it first (squad end app z ...)` })
      }
      return '{}'
    })
    await s.run({ name: 'card.delete', args: { key: 'z' } })
    assert.deepEqual(s.squad.map((c) => c.args.slice(0, 4)), [['card', 'rm', 'app', 'z'], ['end', 'app', 'z', 'cancel'], ['card', 'rm', 'app', 'z']])
  })
}

test('a running card is not ended behind the owner: the refusal is shown', async () => {
  const s = stub(() => {
    throw Object.assign(new Error('exit 1'), { code: 1, stdout: '', stderr: 'squad: card rm: app/z has a worker that is running, which can still move; end it first (squad end app z ...)' })
  })
  await assert.rejects(s.run({ name: 'card.delete', args: { key: 'z' } }))
  assert.equal(s.squad.length, 1)
})

test('when the delete still fails after the stopped run was cancelled, the owner is told both', async () => {
  const s = stub((args) => {
    if (args[0] === 'card') throw Object.assign(new Error('exit 1'), { code: 1, stdout: '', stderr: 'squad: card rm: app/z has a worker that is stopped, which can still move; end it first (squad end app z ...)' })
    return '{}'
  })
  await assert.rejects(s.run({ name: 'card.delete', args: { key: 'z' } }), (e: { error?: { message?: string } }) => /was cancelled, but the card is still there/.test(e.error?.message ?? String(e)))
  assert.equal(s.squad.length, 3)
})
