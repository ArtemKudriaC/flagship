import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { areas } from '../../src/data/areas'
import type { Command, CommandName } from '../../src/shared/contract'
import { SourceError } from '../../src/data/source'
import { SquadSource } from '../../src/data/squad/SquadSource'

const bin = process.env.SQUAD_BIN
if (!bin || !fs.existsSync(bin)) {
  console.error('ERROR: set SQUAD_BIN to a built squad binary (see docs/data-contract.md, "Run the integration test").')
  process.exit(2)
}

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-squad-')))
const root = path.join(tmp, 'root')
const state = path.join(root, '.claude', 'squad')
const userData = path.join(tmp, 'userdata')
fs.mkdirSync(state, { recursive: true })
fs.mkdirSync(path.join(tmp, 'stub'))
const stub = path.join(tmp, 'stub', 'claude')
fs.writeFileSync(
  stub,
  '#!/bin/sh\nprintf "%s\\n" "$*" >> "$(dirname "$0")/claude.log"\ncase "$1" in\n  --bg) echo "Started in the background. claude attach abc12345" ;;\n  agents) echo "[]" ;;\nesac\n',
  { mode: 0o755 },
)
const squadBin: string = bin
process.env.SQUAD_CLAUDE = stub
process.env.SQUAD_BIN = bin
process.env.SQUAD_ROOT = root
for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT']) delete process.env[k]

const opened: { file: string; mode: string }[] = []
const src = new SquadSource(areas, { bin, root, userData, host: { open: async (file, mode) => void opened.push({ file, mode }) } })

type Status = 'verified' | 'skipped: owner-only under a Claude process' | 'not exercised'
const results: [string, Status, string][] = []
let failed = 0

async function step(name: string, fn: () => Promise<void>, owner = false): Promise<void> {
  try {
    await fn()
    results.push([name, 'verified', ''])
    console.log(`ok      ${name}`)
  } catch (e) {
    if (owner && e instanceof SourceError && /owner/i.test(e.error.message)) {
      results.push([name, 'skipped: owner-only under a Claude process', e.error.message])
      console.log(`skipped ${name}: ${e.error.message}`)
      return
    }
    failed++
    console.log(`FAILED  ${name}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

const run = (name: CommandName, args: Record<string, unknown>) => src.run({ name, args } as Command)
const snap = () => src.snapshot()
const stateFile = (...p: string[]) => path.join(state, ...p)
const sh = (file: string, args: string[], cwd: string) => execFileSync(file, args, { cwd, stdio: 'pipe' })
const refresh = () => src.run({ name: 'lead.settings', args: { project: 'app' } })

async function main(): Promise<void> {
  const repos = path.join(tmp, 'repos')
  for (const n of ['app', 'web']) {
    fs.mkdirSync(path.join(repos, n), { recursive: true })
    sh('git', ['init', '-q', '-b', 'main'], path.join(repos, n))
    sh('git', ['remote', 'add', 'origin', `git@github.com:team/${n}.git`], path.join(repos, n))
  }
  fs.writeFileSync(path.join(repos, 'app', 'package.json'), '{"scripts":{"test":"node --test"}}')

  await step('project.add (start with repos, stub claude)', async () => {
    await run('project.add', { path: path.join(repos, 'app') })
    await run('project.add', { path: path.join(repos, 'web') })
    await src.start(() => {})
    assert.deepEqual(Object.keys(snap().projects).sort(), ['app', 'web'])
    assert.ok(snap().leads.app)
  })

  await step('project.inspect (app-side folder read)', async () => {
    await run('project.inspect', { path: path.join(repos, 'app') })
    const info = snap().folders[path.join(repos, 'app')]
    assert.equal(info.remote.origin, 'team/app')
    assert.equal(info.tests, 'npm test')
    assert.equal(info.known, true)
  })

  await step('card.create', async () => {
    await run('card.create', { project: 'app', title: 'First card', body: 'Do the first thing.', effort: 'high', jira: 'APP-1' })
    await run('card.create', { project: 'app', title: 'Second card' })
    await run('card.create', { project: 'app', title: 'Third card' })
    const c = snap().cards['first-card']
    assert.equal(c.title, 'First card')
    assert.equal(c.effort, 'high')
    assert.equal(c.jira, 'APP-1')
    assert.equal(c.body.trim(), 'Do the first thing.')
    assert.equal(c.state, 'queued')
  })

  await step('card.update', async () => {
    await run('card.update', { key: 'first-card', title: 'First card, renamed', effort: 'low', body: 'New body.' })
    const c = snap().cards['first-card']
    assert.equal(c.title, 'First card, renamed')
    assert.equal(c.effort, 'low')
    assert.equal(c.body.trim(), 'New body.')
  })

  await step('card.setDeps', async () => {
    await run('card.setDeps', { key: 'second-card', deps: ['first-card'] })
    assert.deepEqual(snap().cards['second-card'].deps, ['first-card'])
    await run('card.setDeps', { key: 'second-card', deps: [] })
    assert.deepEqual(snap().cards['second-card'].deps, [])
  })

  const queued = (keys: string[]) =>
    fs.writeFileSync(
      stateFile('app', 'queue.json'),
      JSON.stringify(keys.map((key, i) => ({ project: 'app', key, priority: 0, queued_at: `2026-12-03T00:00:0${i}Z`, blocker: { kind: 'new', text: '' } }))),
    )

  await step('card.moveToEnd', async () => {
    queued(['first-card', 'second-card', 'third-card'])
    await refresh()
    await run('card.moveToEnd', { key: 'first-card' })
    assert.deepEqual(snap().queue.app, ['second-card', 'third-card', 'first-card'])
  })

  await step('card.reorder', async () => {
    await run('card.reorder', { project: 'app', order: ['third-card', 'first-card', 'second-card'] })
    assert.deepEqual(snap().queue.app, ['third-card', 'first-card', 'second-card'])
  })

  await step('card.archive', async () => {
    await run('card.archive', { key: 'third-card' })
    assert.equal(snap().cards['third-card'].state, 'archived')
  })

  await step('archive.delete (remove an archived card)', async () => {
    await run('archive.delete', { kind: 'card', id: 'third-card' })
    assert.equal(snap().cards['third-card'], undefined)
  })

  await step('card.delete', async () => {
    await run('card.create', { project: 'app', title: 'Temporary' })
    assert.ok(snap().cards.temporary)
    await run('card.delete', { key: 'temporary' })
    assert.equal(snap().cards.temporary, undefined)
  })

  await step('lead.settings: model and effort', async () => {
    await run('lead.settings', { project: 'app', model: 'Sonnet 5.5', effort: 'low' })
    assert.equal(snap().leads.app.model, 'Sonnet 5.5')
    assert.equal(snap().leads.app.effort, 'low')
  })

  await step('lead.settings: workers', async () => {
    await run('lead.settings', { project: 'app', workers: 2 })
    assert.equal(snap().leads.app.workers.max, 2)
  })

  await step('lead.settings: name (rename)', async () => {
    await run('lead.settings', { project: 'app', name: 'The app' })
    assert.equal(snap().projects.app.name, 'The app')
  }, true)

  await step('lead.start (stub claude, no tokens)', async () => {
    await run('lead.start', { project: 'web' })
    assert.ok(fs.readFileSync(path.join(tmp, 'stub', 'claude.log'), 'utf8').includes('--bg'))
  })

  await step('lead.stop', async () => {
    await run('lead.stop', { project: 'web' })
  })

  await step('lead.tell (exit 3 counts as sent) shows in the lead thread', async () => {
    await run('lead.tell', { project: 'app', text: 'keep going on the first card' })
    assert.ok(Object.values(snap().messages['lead-app']).some((m) => m.text === 'keep going on the first card' && m.author === 'owner'))
  })

  const attached = path.join(tmp, 'shot.png')
  fs.writeFileSync(attached, 'png')
  await step('thread.post on the lead thread with an attachment, then attachment.open', async () => {
    await run('thread.post', { thread: 'lead-app', text: 'here is a screenshot', attachments: [{ path: attached }] })
    const msg = Object.values(snap().messages['lead-app']).find((m) => m.text === 'here is a screenshot')
    assert.ok(msg)
    assert.equal(msg.attachments[0].name, 'shot.png')
    await run('attachment.open', { thread: 'lead-app', id: 'shot.png' })
    await run('attachment.open', { thread: 'lead-app', id: 'shot.png', save: true })
    assert.deepEqual(opened.map((o) => o.mode), ['open', 'save'])
    assert.ok(opened[0].file.endsWith('shot.png') && fs.existsSync(opened[0].file))
  })

  await step('thread.create (topic) and thread.post into it', async () => {
    await new Promise((r) => setTimeout(r, 1200))
    await run('thread.create', { title: 'VAT questions', kind: 'topic', project: 'app' })
    const t = Object.values(snap().threads).find((x) => x.title === 'VAT questions')
    assert.ok(t)
    assert.equal(t.kind, 'topic')
    await run('thread.post', { thread: t.id, text: 'Is the VAT line in?' })
    assert.ok(Object.values(snap().messages[t.id]).some((m) => m.text === 'Is the VAT line in?'))
  })

  await step('thread.read', async () => {
    await run('thread.read', { id: 'lead-app' })
    const cursors = JSON.parse(fs.readFileSync(stateFile('app', 'reads.json'), 'utf8'))
    assert.ok(Object.values(cursors).some((c) => Object.keys(c as object).length > 0))
  })

  await step('thread.archive (topic)', async () => {
    const t = Object.values(snap().threads).find((x) => x.title === 'VAT questions')!
    await run('thread.archive', { id: t.id })
    assert.equal(snap().threads[t.id].archived, true)
  }, true)

  await step('thread.create (group: channel with a responder)', async () => {
    await run('thread.create', { title: 'Team room', kind: 'group', id: 'team', defaultResponder: 'app', members: ['app', 'web'] })
    assert.equal(snap().threads.team.kind, 'group')
    assert.equal(snap().threads.team.defaultResponder, 'app')
  }, true)

  await step('thread.post into the group with an @project mention', async () => {
    if (!snap().threads.team) throw new SourceError({ code: 'failed', message: 'needs the group, which only the owner can open' })
    await run('thread.post', { thread: 'team', text: 'status please', to: 'app' })
    assert.ok(Object.values(snap().messages.team).some((m) => m.text === '@app status please'))
  }, true)

  await step('thread.setResponder', async () => {
    if (!snap().threads.team) throw new SourceError({ code: 'failed', message: 'needs the group, which only the owner can open' })
    await run('thread.setResponder', { id: 'team', project: 'web' })
    assert.equal(snap().threads.team.defaultResponder, 'web')
  }, true)

  await step('thread.rename (group)', async () => {
    if (!snap().threads.team) throw new SourceError({ code: 'failed', message: 'needs the group, which only the owner can open' })
    await run('thread.rename', { id: 'team', title: 'Team' })
    assert.equal(snap().threads.team.title, 'Team')
  }, true)

  await step('thread.archive then thread.restore (group)', async () => {
    if (!snap().threads.team) throw new SourceError({ code: 'failed', message: 'needs the group, which only the owner can open' })
    await run('thread.archive', { id: 'team' })
    assert.equal(snap().threads.team.archived, true)
    await run('thread.restore', { id: 'team' })
    assert.equal(snap().threads.team.archived, false)
  }, true)

  await step('ask.answer (a lead ask in needs-you)', async () => {
    const out = execFileSync(squadBin, ['ask', 'app', 'Which key should I use?', '--card', 'first-card', '--option', 'test', '--option', 'live', '--default', 'test'], { env: process.env, cwd: root }).toString()
    const id = JSON.parse(out).id
    await refresh()
    assert.equal(snap().asks[id]?.title, 'Which key should I use?')
    assert.deepEqual(snap().asks[id].options, ['test', 'live'])
    assert.equal((snap().cards['first-card'].detail?.held as { id?: string } | undefined)?.id, id)
    await run('ask.answer', { id, text: 'test' })
    assert.equal(snap().asks[id], undefined)
  })

  await step('chief: conversation, drafts and chief.confirm (chief send)', async () => {
    fs.mkdirSync(stateFile('chief', 'drafts'), { recursive: true })
    fs.writeFileSync(stateFile('chief', 'conversation.jsonl'), `${JSON.stringify({ id: 't1', ts: '2026-12-11T09:00:00Z', question: 'What blocks Friday?', answer: 'The first card.', drafts: ['d1'] })}\n`)
    fs.writeFileSync(stateFile('chief', 'drafts', 'd1.json'), JSON.stringify({ id: 'd1', project: 'app', text: 'Ship the first card next.', created_at: '2026-12-11T09:00:00Z', status: 'draft' }))
    await refresh()
    const conv = snap().chief.chief
    assert.equal(conv.messages['t1-a'].text, 'The first card.')
    assert.equal(conv.messages['t1-d1'].draft?.text, 'Ship the first card next.')
    await run('chief.confirm', { conversation: 'chief', draft: 'd1' })
    assert.equal(snap().chief.chief.messages['t1-d1'].muted, true)
  }, true)

  await step('chief.discard and chief.new (app-side)', async () => {
    fs.mkdirSync(stateFile('chief', 'drafts'), { recursive: true })
    fs.writeFileSync(stateFile('chief', 'drafts', 'd2.json'), JSON.stringify({ id: 'd2', project: 'web', text: 'Skip it.', created_at: '2026-12-11T09:01:00Z', status: 'draft' }))
    fs.appendFileSync(stateFile('chief', 'conversation.jsonl'), `${JSON.stringify({ id: 't2', ts: '2026-12-11T09:05:00Z', question: 'again?', answer: 'no', drafts: ['d2'] })}\n`)
    await refresh()
    await run('chief.discard', { conversation: 'chief', draft: 'd2' })
    assert.equal(snap().chief.chief.messages['t2-d2'].text, 'Draft discarded.')
    await run('chief.new', { id: 'chief-next' })
    assert.ok(snap().chief['chief-next'])
  })

  await step('settings.set (app-side file in userData)', async () => {
    await run('settings.set', { key: 'archiveAfterDays', value: 14 })
    await run('settings.set', { key: 'pushToPhone', value: true })
    assert.equal(snap().settings.archiveAfterDays, 14)
    assert.equal((snap().settings as { pushToPhone?: boolean }).pushToPhone, true)
    assert.equal(JSON.parse(fs.readFileSync(path.join(userData, 'app-state.json'), 'utf8')).settings.archiveAfterDays, 14)
  })

  await step('project.archive then archive.restore (project)', async () => {
    await run('project.archive', { project: 'web' })
    assert.equal(snap().projects.web.archived, true)
    await run('archive.restore', { kind: 'project', id: 'web' })
    assert.equal(snap().projects.web.archived, false)
  }, true)

  await step('machine and card.sendToMachine answer "Only this Mac for now"', async () => {
    for (const [name, args] of [['machine.switch', { id: 'x' }], ['machine.connect', { host: 'x' }], ['card.sendToMachine', { key: 'first-card', machine: 'x' }]] as const) {
      await assert.rejects(run(name, args), (e: unknown) => e instanceof SourceError && e.error.code === 'only-this-mac' && e.error.message === 'Only this Mac for now')
    }
  })

  await step('a squad without snapshot still opens (fallback path)', async () => {
    const old = path.join(tmp, 'stub', 'old-squad')
    fs.writeFileSync(old, `#!/bin/sh\ncase "$1" in\n  status|needs-you|queue) exec "${squadBin}" "$@" ;;\n  *) echo "usage: squad lease <project> <key> | squad ship <project> <run>" >&2; exit 2 ;;\nesac\n`, { mode: 0o755 })
    const legacy = new SquadSource(areas, { bin: old, root, userData: '' })
    const s = await legacy.start(() => {})
    legacy.stop()
    assert.ok(s.leads.app)
    assert.deepEqual(Object.keys(s.cards), [])
    assert.match(s.settings.thisMac.version, /older squad/)
  })

  const NOT_EXERCISED: [string, string][] = [
    ['ask.decide', 'needs a queue item, and the queue read asks a forge; owner-only'],
    ['chief.send', 'chief ask runs a Claude turn and spends tokens'],
    ['jira.sendToWork', 'needs a Jira issue from the REST service; the card new line is covered by unit tests'],
    ['secret.store', 'asks for a key in a macOS dialog, then answers the ask'],
    ['secret.useSaved', 'reads the Keychain, then answers the ask'],
    ['proposal.decide', 'needs a proposal from the ai-core failure file; the app file write is covered by unit tests'],
    ['connection.connect', 'probes gh, glab, claude and the Keychain on this Mac'],
    ['connection.signin', 'probes gh, glab, claude and the Keychain on this Mac'],
    ['connection.disconnect', 'would delete the real Jira token; argv covered by unit tests'],
  ]
  for (const [n, why] of NOT_EXERCISED) results.push([n, 'not exercised', why])

  src.stop()
  const skipped = results.filter((r) => r[1].startsWith('skipped'))
  console.log(`\n${results.filter((r) => r[1] === 'verified').length} verified, ${skipped.length} skipped (owner-only under a Claude process), ${NOT_EXERCISED.length} not exercised, ${failed} failed`)
  for (const r of skipped) console.log(`  skipped: ${r[0]}`)
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
