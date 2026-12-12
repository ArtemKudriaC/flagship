import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { settingKeyProblem, type CommandName, type Snapshot } from '../../shared/contract'
import { folderName, projectSlug, type FolderInfo } from '../../shared/contract-projects'
import type { TeamIssue } from '../../shared/contract-team'
import { askId } from '../areas/shared'
import { fail, SourceError, type DataArea, type SquadCtx, type SquadHandler } from '../source'
import type { AppState } from './appstate'
import { planOpen, savePasted, type OpenMode } from './attach'
import { checkServer, type Machines } from './machine'
import { modelAlias, type Refs } from './map'
import { NOT_SERVED_TEXT, pairThisMac } from './remote'
import { isTimeout, SLOW_TIMEOUT, type Exec, type Squad } from './runner'

export interface Host {
  open(file: string, mode: OpenMode): Promise<void>
}

export interface RealCtx extends SquadCtx {
  squad: Squad
  refs: Refs
  app: AppState
  host: Host
  exec: Exec
  remote: () => boolean
  switchMachine(change: (m: Machines) => void): Promise<void>
  root: string
  userData: string
  setFolder(key: string, info: FolderInfo): void
  setLive(path: string[], value: unknown): void
  requestId(): string
  now(): string
}

type Handler = (args: any, ctx: RealCtx) => Promise<void>

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/
const JIRA_KEY = /^[A-Z][A-Z0-9]*-\d+$/
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const ONLY_THIS_MAC = 'Only this Mac for now'

const slug = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !SLUG.test(v)) return fail('invalid-command', `${what} is not a valid name`)
  return v
}

export const optionProof = (text: string): string => (text.startsWith('--') ? ` ${text}` : text)

const effortOf = (v: unknown): string => {
  if (typeof v !== 'string' || !EFFORTS.includes(v)) return fail('invalid-command', `effort is one of ${EFFORTS.join(', ')}`)
  return v
}

const serverOnly = (c: RealCtx, command: string): void => {
  if (c.remote()) fail('not-served-remotely', NOT_SERVED_TEXT, command)
}

const nothing = (command: string, why: string): never => fail('missing-squad-command', why, command)

const cardRef = (ctx: RealCtx, key: string): { project: string; key: string } => {
  const ref = ctx.refs.cards.get(key)
  if (ref) return { project: slug(ref.project, 'project'), key: slug(ref.key, 'card') }
  const card = ctx.snap.cards[key]
  if (!card) return fail('not-found', `card ${key} not found`)
  return { project: slug(card.project, 'project'), key: slug(key, 'card') }
}

const checkedRef = <T extends { project: string; thread: string | null; all?: string[] }>(ref: T): T => {
  slug(ref.project, 'project')
  if (ref.thread !== null) slug(ref.thread, 'thread')
  for (const t of ref.all ?? []) slug(t, 'thread')
  return ref
}

const threadRef = (ctx: RealCtx, id: string): { project: string; thread: string | null; all: string[]; kind: string } => {
  const ref = ctx.refs.threads.get(id)
  if (ref) return checkedRef(ref)
  const t = ctx.snap.threads[id]
  if (!t) return fail('not-found', `thread ${id} not found`)
  return checkedRef({ project: id, thread: null, all: [], kind: t.kind })
}

const STOPPED_WORKER = /has a worker that is (stopped|orphaned|failed|held|unmet|interrupted)\b.*end it first/

async function endedFirst(c: RealCtx, ref: { project: string; key: string }, argv: string[]): Promise<void> {
  try {
    await c.squad(argv)
  } catch (e) {
    if (!(e instanceof SourceError) || !STOPPED_WORKER.test(e.error.message)) throw e
    await c.squad(['end', ref.project, ref.key, 'cancel', 'removed by the owner in Flagship'])
    try {
      await c.squad(argv)
    } catch (again) {
      fail('failed', `The stopped run of ${ref.key} was cancelled, but the card is still there: ${again instanceof SourceError ? again.error.message : String(again)}`)
    }
  }
}

export const queueOf = (ctx: RealCtx, project: string): string[] =>
  (ctx.snap.queue[project] ?? []).map((k) => slug(ctx.refs.cards.get(k)?.key ?? k, 'card'))

const retrying = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (e) {
    if (isTimeout(e)) return run()
    throw e
  }
}

const post = (ref: { project: string; thread: string | null }, text: string, attachments: unknown): string[] => {
  checkedRef(ref)
  const args = ['post', ref.project, ref.thread ?? '-', optionProof(text)]
  if (Array.isArray(attachments)) {
    for (const a of attachments as { path?: unknown }[]) {
      if (typeof a?.path !== 'string' || !a.path) return fail('invalid-command', 'An attached file has no path. Attach it again.')
      args.push('--attach', a.path)
    }
  }
  return args
}

const DECISIONS = ['approve', 'reject', 'rework', 'defer']

const expand = (p: string): string => (p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p)

async function git(exec: Exec, dir: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await exec('git', ['-C', dir, ...args], { cwd: dir, env: process.env, timeout: 5000, maxBuffer: 1e6 })
    return stdout.trim()
  } catch {
    return ''
  }
}

export async function inspectFolder(exec: Exec, given: string, known: Snapshot['projects']): Promise<FolderInfo> {
  const dir = expand(given)
  if (!path.isAbsolute(dir) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return fail('not-found', `${given} is not a folder`)
  const [branch, origin] = await Promise.all([git(exec, dir, ['rev-parse', '--abbrev-ref', 'HEAD']), git(exec, dir, ['remote', 'get-url', 'origin'])])
  const has = (f: string) => fs.existsSync(path.join(dir, f))
  let tests = ''
  try {
    if (has('package.json') && JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts?.test) tests = 'npm test'
  } catch {
    tests = ''
  }
  if (!tests) tests = has('Cargo.toml') ? 'cargo test' : has('go.mod') ? 'go test ./...' : has('pyproject.toml') ? 'pytest' : ''
  const name = folderName(dir)
  return {
    path: given,
    name,
    branch,
    remote: { host: /gitlab/i.test(origin) ? 'GitLab' : 'GitHub', origin: origin.replace(/^.*[:/]([^/:]+\/[^/]+?)(?:\.git)?$/, '$1') },
    tests,
    known: Boolean(known[projectSlug(given)]),
  }
}

const handlers: Partial<Record<CommandName, Handler>> = {
  'lead.start': async ({ project }, c) => void (await c.squad(['start', slug(project, 'project')], { timeout: SLOW_TIMEOUT })),
  'lead.stop': async ({ project }, c) => void (await c.squad(['stop', slug(project, 'project')])),
  'lead.settings': async ({ project, model, effort, workers, name, tests, merges, rounds, sources }, c) => {
    const p = slug(project, 'project')
    const lead = c.snap.leads[p]
    const changed = (v: unknown, cur: unknown) => v !== undefined && JSON.stringify(v) !== JSON.stringify(cur)
    if ([[tests, lead?.tests], [merges, lead?.merges], [rounds, lead?.rounds], [sources, lead?.sources]].some(([v, cur]) => changed(v, cur))) {
      nothing('lead.settings', 'squad has no command for lead tests, merge rules, review rounds or task sources')
    }
    const args = ['model', p]
    if (changed(model, lead?.model) && typeof model === 'string') args.push(slug(modelAlias(model), 'model'))
    if (changed(effort, lead?.effort)) args.push('--effort', effortOf(effort))
    if (args.length > 2) await c.squad(args)
    if (changed(workers, lead?.workers.max)) {
      if (!Number.isInteger(workers) || workers < 1 || workers > 10) fail('invalid-command', 'workers is a whole number from 1 to 10')
      await c.squad(['model', p, '--workers', String(workers)])
    }
    if (changed(name, lead?.name) && typeof name === 'string') await c.squad(['rename', p, name])
  },
  'lead.tell': async ({ project, text, thread, attachments }, c) => {
    const p = slug(project, 'project')
    if (thread || (Array.isArray(attachments) && attachments.length)) {
      const ref = c.refs.threads.get(thread ?? `lead-${p}`) ?? { project: p, thread: null }
      await c.squad(post(ref, text, savePasted(attachments, c.userData)))
      return
    }
    const id = c.requestId()
    await retrying(() => c.squad(['tell', p, '--request-id', id, text]))
  },
  'project.add': async ({ path: dir, name }, c) => {
    serverOnly(c, 'project.add')
    const repo = folderName(expand(dir))
    if (!/^[A-Za-z0-9._-]+$/.test(repo)) fail('invalid-command', 'the folder name is not a repo name')
    await c.squad(['start', slug(projectSlug(dir, name), 'project'), '--repos', repo], { timeout: SLOW_TIMEOUT })
  },
  'project.inspect': async ({ path: dir }, c) => {
    serverOnly(c, 'project.inspect')
    const info = await inspectFolder(c.exec, dir, c.snap.projects)
    c.setFolder(dir, info)
  },
  'project.archive': async ({ project }, c) => void (await c.squad(['archive', slug(project, 'project')])),
  'project.unarchive': async ({ project }, c) => void (await c.squad(['unarchive', slug(project, 'project')])),
  'card.create': async ({ project, title, body, effort, jira, hold }, c) => {
    if (hold) nothing('card.create', 'squad cannot create a card on hold')
    const args = ['card', 'new', slug(project, 'project'), '--title', title]
    if (effort !== undefined) args.push('--effort', effortOf(effort))
    if (jira !== undefined) {
      if (!JIRA_KEY.test(jira)) fail('invalid-command', 'jira is an issue key such as ABC-123')
      args.push('--jira', jira)
    }
    await c.squad([...args, '--body-file', '-', '--json'], { input: body ?? '' })
  },
  'card.update': async ({ key, title, body, effort }, c) => {
    const ref = cardRef(c, key)
    const args = ['card', 'edit', ref.project, ref.key]
    if (title !== undefined) args.push('--title', title)
    if (effort !== undefined) args.push('--effort', effortOf(effort))
    if (body !== undefined) args.push('--body-file', '-')
    if (args.length === 4) fail('invalid-command', 'card.update changes nothing')
    await c.squad([...args, '--json'], body !== undefined ? { input: body } : {})
  },
  'card.delete': async ({ key }, c) => {
    const ref = cardRef(c, key)
    await endedFirst(c, ref, ['card', 'rm', ref.project, ref.key, '--json'])
  },
  'card.archive': async ({ key }, c) => {
    const ref = cardRef(c, key)
    await endedFirst(c, ref, ['card', 'archive', ref.project, ref.key, '--json'])
  },
  'card.hold': async () => nothing('card.hold', 'squad has no command to hold one card'),
  'card.release': async () => nothing('card.release', 'squad has no command to release a held card'),
  'card.stop': async () => nothing('card.stop', 'squad stops a whole project, not one card'),
  'card.restore': async () => nothing('card.restore', 'squad has no command to bring back an archived card'),
  'card.moveToEnd': async ({ key }, c) => {
    const ref = cardRef(c, key)
    const queue = queueOf(c, ref.project)
    const last = queue[queue.length - 1]
    if (last && last !== ref.key) await c.squad(['queue', 'move', ref.project, ref.key, '--after', last, '--json'])
  },
  'card.reorder': async ({ project, order }, c) => {
    const p = slug(project, 'project')
    const queue = queueOf(c, p)
    const want = (order as string[]).map((k) => slug(c.refs.cards.get(k)?.key ?? k, 'card')).filter((k) => queue.includes(k))
    const sim = [...queue]
    for (let i = 0; i < want.length; i++) {
      if (sim[i] === want[i]) continue
      const args = ['queue', 'move', p, want[i], ...(i === 0 ? ['--top'] : ['--after', want[i - 1]]), '--json']
      await c.squad(args)
      sim.splice(sim.indexOf(want[i]), 1)
      sim.splice(i, 0, want[i])
    }
  },
  'card.setDeps': async ({ key, deps }, c) => {
    const ref = cardRef(c, key)
    const names = (deps as string[]).map((d) => {
      const r = c.refs.cards.get(d)
      if (!r) return slug(d, 'dependency')
      return r.project === ref.project ? r.key : `${r.project}/${r.key}`
    })
    await c.squad(['card', 'edit', ref.project, ref.key, '--after', names.join(','), '--json'])
  },
  'card.sendToMachine': async () => fail('only-this-mac', ONLY_THIS_MAC, 'card.sendToMachine'),
  'machine.switch': async ({ id }, c) => c.switchMachine((m) => m.use(id)),
  'machine.connect': async ({ host, user }, c) => {
    const server = checkServer(host, user)
    await c.switchMachine((m) => m.connect(server))
  },
  'remote.pair': async ({ name }, c) => {
    if (!c.snap.settings.remote?.on) fail('invalid-command', 'This Mac is not set to work with a server', 'remote.pair')
    c.setLive(['settings', 'remote', 'pairCommand'], await pairThisMac(c.squad, name))
  },
  'ask.dismiss': async ({ id }, c) =>
    c.app.update((d) => {
      if (!d.dismissedAsks.includes(id)) d.dismissedAsks.push(id)
      d.hiddenAt[`ask:${id}`] = c.now()
    }),
  'ask.answer': async ({ id, text }, c) => void (await c.squad(['answer', askId(id), text, '--via', 'cockpit'])),
  'ask.decide': async ({ id, decision, feedback }, c) => {
    if (!DECISIONS.includes(decision)) fail('invalid-command', `the decision is one of ${DECISIONS.join(', ')}`)
    const ask = askId(id)
    const stuck = /^[^:]+:(?:orphan|after|stopped)-/.test(ask)
    const verb = stuck ? (decision === 'approve' ? 'restart' : 'cancel') : decision
    const rid = c.requestId()
    const args = ['decide', '--request-id', rid, ask, verb]
    if (feedback) args.push(optionProof(feedback))
    await retrying(() => c.squad(args))
  },
  'thread.post': async ({ thread, text, attachments, to }, c) => {
    const ref = threadRef(c, thread)
    const said = to && !text.includes(`@${to}`) ? `@${to} ${text}` : text
    await c.squad(post(ref, said, savePasted(attachments, c.userData)))
  },
  'thread.create': async ({ title, kind, defaultResponder, project, id }, c) => {
    if (kind === 'group') {
      const name = typeof id === 'string' && SLUG.test(id) ? id : projectSlug(title)
      const args = ['channel', slug(name, 'channel')]
      if (defaultResponder) args.push('--responder', slug(defaultResponder, 'responder'))
      await c.squad([...args, title.startsWith('-') ? name : title])
      await c.squad(['rename', name, title])
      return
    }
    if (kind === 'topic' && project) {
      await c.squad(['post', slug(project, 'project'), '-', optionProof(title)])
      return
    }
    nothing('thread.create', 'squad opens a group chat or a topic with a first message')
  },
  'thread.rename': async ({ id, title }, c) => {
    const ref = threadRef(c, id)
    if (ref.kind !== 'group') nothing('thread.rename', 'squad names a topic by its first message')
    await c.squad(['rename', ref.project, title])
  },
  'thread.archive': async ({ id }, c) => {
    const ref = threadRef(c, id)
    if (ref.kind === 'group') await c.squad(['archive', ref.project])
    else if (ref.kind === 'topic' && ref.thread) await c.squad(['resolve', ref.project, ref.thread])
    else nothing('thread.archive', 'squad cannot archive the lead thread')
  },
  'thread.restore': async ({ id }, c) => {
    const ref = threadRef(c, id)
    if (ref.kind !== 'group') nothing('thread.restore', 'squad has no command to reopen a topic without a message')
    await c.squad(['unarchive', ref.project])
  },
  'thread.delete': async ({ id }, c) => {
    if (threadRef(c, id).kind === 'lead') nothing('thread.delete', 'a lead thread cannot be deleted')
    c.app.update((d) => {
      if (!d.deletedThreads.includes(id)) d.deletedThreads.push(id)
      d.hiddenAt[`thread:${id}`] = c.now()
    })
  },
  'thread.addLead': async () => nothing('thread.addLead', 'squad group chats have no member list; a lead joins when it is mentioned'),
  'thread.setResponder': async ({ id, project }, c) => {
    const ref = threadRef(c, id)
    await c.squad(['channel', ref.project, '--responder', slug(project, 'responder')])
  },
  'thread.read': async ({ id }, c) => {
    const ref = threadRef(c, id)
    for (const t of ref.all) await c.squad(['read', ref.project, t])
  },
  'attachment.open': async ({ thread, id, save }, c) => {
    serverOnly(c, 'attachment.open')
    const att = Object.values(c.snap.messages[thread] ?? {}).flatMap((m) => m.attachments).find((a) => a.id === id) as { path?: string } | undefined
    if (!att?.path) return fail('not-found', `attachment ${id} not found`)
    const plan = planOpen(att.path, Boolean(save), { root: c.root, userData: c.userData })
    await c.host.open(plan.file, plan.mode)
  },
  'chief.send': async ({ conversation, text, attachments }, c) => {
    const files = savePasted(attachments, c.userData).flatMap((a) => (a.path ? [a.path] : []))
    const said = files.length ? `${text}\n\nAttached files on this Mac:\n${files.map((f) => `- ${f}`).join('\n')}`.trim() : text
    if (typeof conversation === 'string' && conversation && conversation !== 'chief' && !c.app.value.chiefStarts.some((s) => s.id === conversation)) {
      c.app.update((d) => void d.chiefStarts.push({ id: conversation, ts: c.now() }))
    }
    await c.squad(['chief', 'ask', optionProof(said), '--json'], { timeout: SLOW_TIMEOUT })
  },
  'chief.confirm': async ({ conversation, draft, text }, c) => {
    const msg = Object.values(c.snap.chief[conversation]?.messages ?? {}).find((m) => m.draft?.id === draft)
    if (!msg?.draft) return fail('not-found', `draft ${draft} not found`)
    const edited = typeof text === 'string' && text.trim() && text.trim() !== msg.draft.text.trim()
    if (edited) {
      for (const p of msg.draft.to) await c.squad(['tell', slug(p, 'project'), '--request-id', c.requestId(), text.trim()])
      c.app.update((d) => void d.editedDrafts.push(draft))
      return
    }
    await c.squad(['chief', 'send', draft, '--json'])
  },
  'chief.discard': async ({ draft }, c) => c.app.update((d) => void d.discardedDrafts.push(draft)),
  'chief.new': async ({ id }, c) => c.app.update((d) => void d.chiefStarts.push({ id: id || `chief-${randomUUID().slice(0, 8)}`, ts: c.now() })),
  'settings.set': async ({ key, value }, c) => {
    const problem = settingKeyProblem(key)
    if (problem) fail('invalid-command', problem)
    if (key === 'thisMac') nothing('settings.set', 'squad has no command for the workers on this Mac')
    c.app.update((d) => void (d.settings[key] = value))
  },
  'proposal.decide': async ({ id, decision }, c) =>
    c.app.update((d) => void (d.proposals[id] = decision === 'approve' ? 'approved' : decision === 'undo' ? 'open' : 'rejected')),
  'team.invite': async () => fail('failed', 'Inviting someone needs a server, and this app has none yet', 'team.invite'),
  'archive.restore': async ({ kind, id }, c) => {
    if (kind === 'project' || kind === 'thread') await c.squad(['unarchive', slug(id, 'name')])
    else nothing('archive.restore', 'squad has no command to bring back an archived card')
  },
  'archive.delete': async ({ kind, id }, c) => {
    if (kind !== 'card') nothing('archive.delete', `squad has no command to delete a ${kind}`)
    const ref = cardRef(c, id)
    await c.squad(['card', 'rm', ref.project, ref.key, '--json'])
  },
  'jira.sendToWork': async ({ key, project }, c) => {
    const issue = c.snap.jira[key]
    if (!issue) return fail('not-found', `issue ${key} not found`)
    const live = Object.values(c.snap.projects).filter((p) => !p.archived)
    const p = project ?? (c.snap.projects[issue.project] ? issue.project : live.length === 1 ? live[0].id : '')
    if (!p) return fail('invalid-command', 'Pick the project this issue goes to')
    if (!JIRA_KEY.test(key)) fail('invalid-command', 'jira is an issue key such as ABC-123')
    await c.squad(['card', 'new', slug(p, 'project'), '--title', issue.title, '--key', key.toLowerCase(), '--jira', key, '--body-file', '-', '--json'], { input: (issue as TeamIssue).detail ? issue.description : await (await import('../areas/team/service')).team.descriptionOf(key, issue.description) })
  },
}

export function realHandlers(areas: DataArea[]): Map<string, SquadHandler> {
  const map = new Map<string, SquadHandler>()
  for (const a of areas) for (const [n, h] of Object.entries(a.squad)) map.set(n, h as SquadHandler)
  for (const [n, h] of Object.entries(handlers)) map.set(n, h as unknown as SquadHandler)
  return map
}

export const OWN_COMMANDS = Object.keys(handlers)
