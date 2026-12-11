import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { jiraTokenProblem, settingKeyProblem, type Connection, type Proposal } from '../../shared/contract'
import { jiraEmailProblem, jiraSiteHost, normaliseJiraSite } from '../../shared/jira-site'
import type { ImproveMetric, RestProposal } from '../../shared/contract-rest'
import { fail, spread, type DataArea, type Entry, type FakeCtx, type RealReadCtx } from '../source'
import type { RealCtx } from '../squad/commands'
import { deviceName } from '../squad/remote'
import type { Exec } from '../squad/runner'
import { OPEN_REFRESH_MS, UsagePoller } from '../squad/usage'
import { need } from './shared'
import { team } from './team/service'
import { verifyJira } from './team/jira-verify'

const KEYCHAIN_SERVICE = 'Flagship'
const KEYCHAIN_ACCOUNT = 'jira-token'
const PROBE_TTL_MS = 60_000
const PROBE_TIMEOUT_MS = 3_000
const TAIL_BYTES = 512 * 1024
const OPEN_LIMIT = 10
const APPLIED_LIMIT = 5

const settingsFile = (ctx: FakeCtx) => {
  const { connections: _c, team: _t, projects: _p, hiddenProjects: _h, voice: _v, chief: _ch, ...rest } = ctx.snap.settings
  return rest
}

const hiddenIds = (ids: string[], project: string, visible: boolean): string[] => {
  const rest = ids.filter((id) => id !== project)
  return visible ? rest : [...rest, project]
}

const setting = (ctx: FakeCtx, key: string, value: unknown) =>
  ctx.write('settings.json', { ...settingsFile(ctx), [key]: value })

const connectionOf = (ctx: FakeCtx, kind: string): Connection =>
  ctx.snap.settings.connections[kind] ?? { kind: kind as Connection['kind'], state: 'none', account: '', required: kind === 'claude' }

const writeConnection = (ctx: FakeCtx, kind: string, patch: Partial<Connection>) =>
  ctx.write(`settings/connections/${kind}.json`, { ...connectionOf(ctx, kind), ...patch })

const KINDS = ['claude', 'github', 'gitlab', 'jira'] as const

const probeEnv = (): NodeJS.ProcessEnv => {
  const home = os.homedir()
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin'), path.join(home, '.cargo', 'bin')]
  return { ...process.env, PATH: [process.env.PATH, ...extra].filter(Boolean).join(':') }
}

interface Probe {
  ok: boolean
  missing: boolean
  text: string
}

const probe = (cmd: string, args: string[]): Promise<Probe> =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: PROBE_TIMEOUT_MS, env: probeEnv(), maxBuffer: 1e6 }, (err, out, errOut) => {
      const code = (err as NodeJS.ErrnoException | null)?.code
      resolve({ ok: !err, missing: code === 'ENOENT', text: `${out}\n${errOut}` })
    })
  })

const forgeState = (p: Probe, re: RegExp): Connection => {
  if (p.ok) return { kind: 'github', state: 'connected', account: p.text.match(re)?.[1] ?? '', required: false }
  const expired = !p.missing && /invalid|expired/i.test(p.text)
  return { kind: 'github', state: expired ? 'expired' : 'none', account: '', required: false }
}

async function probeAll(): Promise<Record<string, Connection>> {
  const [claude, gh, glab, jira] = await Promise.all([
    probe('claude', ['--version']),
    probe('gh', ['auth', 'status']),
    probe('glab', ['auth', 'status']),
    probe('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT]),
  ])
  return {
    claude: { kind: 'claude', state: claude.ok ? 'connected' : 'none', account: '', required: true },
    github: { ...forgeState(gh, /account (\S+)/), kind: 'github' },
    gitlab: { ...forgeState(glab, /(?:account|as) (\S+)/), kind: 'gitlab' },
    jira: { kind: 'jira', state: jira.ok ? 'connected' : 'none', account: '', required: false },
  }
}

let probed: { at: number; value: Record<string, Connection> } | null = null

async function connections(): Promise<Record<string, Connection>> {
  if (!probed || Date.now() - probed.at > PROBE_TTL_MS) probed = { at: Date.now(), value: await probeAll() }
  return probed.value
}

const WHY: Record<string, string> = {
  claude: 'Claude Code is not available. Run claude in a terminal and sign in.',
  github: 'GitHub is not signed in. Run gh auth login in a terminal.',
  gitlab: 'GitLab is not signed in. Run glab auth login in a terminal.',
  jira: 'Jira needs an API token, and squad has none in the Keychain yet.',
}

export const jiraKeychainScript = (token: string): string => {
  const problem = jiraTokenProblem(token)
  if (problem) fail('invalid-command', problem)
  const quoted = `"${token.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  return `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${quoted}\n`
}

export async function storeJiraToken(token: string, exec: Exec): Promise<void> {
  const script = jiraKeychainScript(token)
  try {
    await exec('security', ['-i'], { cwd: os.homedir(), env: probeEnv(), timeout: 8000, maxBuffer: 1e6, input: script })
  } catch {
    fail('failed', 'The Keychain refused the Jira token')
  }
}

interface JiraConnectArgs {
  site?: unknown
  email?: unknown
  token: string
}

export async function connectJira(a: JiraConnectArgs, c: Pick<RealCtx, 'exec' | 'app'>, fetchImpl: typeof fetch = globalThis.fetch): Promise<void> {
  const tokenProblem = jiraTokenProblem(a.token)
  if (tokenProblem) fail('invalid-command', tokenProblem)
  const origin = normaliseJiraSite(a.site)
  if (!origin) return fail('invalid-command', 'The Jira site is not a valid https address')
  const emailProblem = jiraEmailProblem(a.email)
  if (emailProblem) return fail('invalid-command', 'The Jira email is not an email address')
  const email = String(a.email).trim()
  await verifyJira(origin, email, a.token, fetchImpl)
  await storeJiraToken(a.token, c.exec)
  c.app.update((d) => {
    d.settings.jiraSite = origin
    d.settings.jiraEmail = email
  })
  probed = null
  await team.jiraConnected(origin, email)
}

export async function disconnectJira(c: Pick<RealCtx, 'exec' | 'app'>): Promise<void> {
  try {
    await c.exec('security', ['delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT], { cwd: os.homedir(), env: process.env, timeout: 8000, maxBuffer: 1e6 })
  } catch (err) {
    const e = err as { code?: unknown; stderr?: unknown; message?: unknown }
    const gone = e.code === 44 || /could not be found/i.test(`${String(e.stderr ?? '')} ${String(e.message ?? '')}`)
    if (!gone) fail('failed', 'The Jira token could not be removed from the Keychain. Jira stays connected', 'connection.disconnect')
  }
  c.app.update((d) => {
    delete d.settings.jiraSite
    delete d.settings.jiraEmail
  })
  probed = null
  team.jiraDisconnected()
}

async function recheck(kind: string): Promise<void> {
  if (!(KINDS as readonly string[]).includes(kind)) fail('invalid-command', `unknown connection ${kind}`)
  probed = null
  const found = (await connections())[kind]
  if (found?.state !== 'connected') fail('failed', WHY[kind])
}

const aicoreDir = (root: string): string => process.env.FLAGSHIP_AICORE || path.join(path.dirname(root), 'ai-core')

interface FailureRecord {
  scored?: string
  since?: string
  repo?: string
  mode?: string
  findings?: number
  runs?: unknown[]
  fix?: string | null
  entry?: string | null
  source?: string
  count?: number
  total?: number
}

interface Tail {
  file: string
  offset: number
  proposals: Map<string, RestProposal>
  daily: { scored: string; count: number; total: number }[]
}

let tail: Tail | null = null

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}...` : s)

function take(t: Tail, rec: FailureRecord): void {
  if (rec.source === 'daily' && rec.scored && typeof rec.count === 'number' && typeof rec.total === 'number') {
    t.daily.push({ scored: rec.scored, count: rec.count, total: rec.total })
    return
  }
  if (!rec.mode || !rec.fix || !rec.scored) return
  const id = `${rec.scored}-${rec.repo ?? 'all'}-${rec.mode}`
  const runs = rec.runs?.length ?? 0
  t.proposals.set(id, {
    id,
    title: clip(rec.fix, 110),
    why: `${rec.findings ?? 0} findings in ${runs} runs`,
    evidence: rec.mode,
    status: rec.entry ? 'approved' : 'open',
    since: rec.since ?? rec.scored,
    repo: rec.repo,
    result: rec.entry ? `rule ${rec.entry}` : undefined,
  })
}

function readTail(file: string): Tail {
  if (!tail || tail.file !== file) tail = { file, offset: 0, proposals: new Map(), daily: [] }
  const size = fs.statSync(file).size
  if (size < tail.offset) tail = { file, offset: 0, proposals: new Map(), daily: [] }
  const first = tail.offset === 0
  const from = first ? Math.max(0, size - TAIL_BYTES) : tail.offset
  if (size === from) return tail
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(size - from)
  try {
    fs.readSync(fd, buf, 0, buf.length, from)
  } finally {
    fs.closeSync(fd)
  }
  const end = buf.lastIndexOf(10)
  if (end < 0) return tail
  tail.offset = from + end + 1
  const lines = buf.subarray(0, end).toString('utf8').split('\n')
  if (first && from > 0) lines.shift()
  for (const line of lines) {
    if (!line.trim()) continue
    try {
      take(tail, JSON.parse(line) as FailureRecord)
    } catch {
      continue
    }
  }
  return tail
}

const oneIn = (count: number, total: number): string => `1 in ${Math.max(1, Math.round(total / count))}`

function metricsOf(t: Tail): ImproveMetric[] {
  const days = t.daily.filter((d) => d.total > 0 && d.count > 0)
  if (days.length < 2) return []
  const a = days[0]
  const b = days[days.length - 1]
  const rate = (d: { count: number; total: number }) => Math.max(1, Math.round(d.total / d.count))
  const change = rate(b) > rate(a) ? 'better' : rate(b) < rate(a) ? 'worse' : 'same'
  return [{ id: 'fail', label: 'Runs that fail', before: oneIn(a.count, a.total), after: oneIn(b.count, b.total), change }]
}

function readProposals(root: string): Entry[] {
  const file = path.join(aicoreDir(root), 'metrics', 'failure-modes.jsonl')
  if (!fs.existsSync(file)) return []
  const t = readTail(file)
  const all = [...t.proposals.values()]
  const byWeight = (a: Proposal, b: Proposal) => Number(b.why.split(' ')[0]) - Number(a.why.split(' ')[0])
  const unique = (list: Proposal[]) => {
    const seen = new Set<string>()
    return list.filter((p) => {
      const k = (p as RestProposal).result ?? p.title
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
  }
  const pick = [
    ...unique(all.filter((p) => p.status === 'open').sort(byWeight)).slice(0, OPEN_LIMIT),
    ...unique(all.filter((p) => p.status === 'approved').sort(byWeight)).slice(0, APPLIED_LIMIT),
  ]
  return [
    { path: ['proposals'], value: Object.fromEntries(pick.map((p) => [p.id, p])) },
    { path: ['improve'], value: { metrics: metricsOf(t) } },
  ]
}

async function readSettings(ctx: RealReadCtx): Promise<Entry[]> {
  const workers = Math.max(0, ...Object.values(ctx.snap.leads).map((l) => l.workers.max))
  return [
    { path: ['settings', 'connections'], value: await connections() },
    { path: ['settings', 'thisMac'], value: { name: 'This Mac', workers, version: process.env.npm_package_version ?? '' } },
  ]
}

let poller: UsagePoller | undefined

export const area: DataArea = {
  name: 'rest',
  reads: [readSettings, async (ctx) => (ctx.remote ? [] : readProposals(ctx.root))],
  rules: [
    { pattern: /^machine\.json$/, json: (_m, d) => [{ path: ['machine'], value: d.id }] },
    { pattern: /^machines\/([^/]+)\.json$/, json: (m, d) => [{ path: ['machines', m[1]], value: d }] },
    { pattern: /^limits\.json$/, json: (_m, d) => [{ path: ['limits'], value: d }] },
    { pattern: /^settings\.json$/, json: (_m, d) => spread(['settings'], d) },
    { pattern: /^hidden-projects\.json$/, json: (_m, d) => [{ path: ['settings', 'hiddenProjects'], value: d.ids ?? [] }] },
    { pattern: /^settings\/connections\/([^/]+)\.json$/, json: (m, d) => [{ path: ['settings', 'connections', m[1]], value: d }] },
    { pattern: /^settings\/team\/([^/]+)\.json$/, json: (m, d) => [{ path: ['settings', 'team', m[1]], value: d }] },
    { pattern: /^proposals\/([^/]+)\.json$/, json: (m, d) => [{ path: ['proposals', m[1]], value: d }] },
  ],
  live: (api) => {
    if (process.env.FLAGSHIP_SOURCE !== 'squad') return () => {}
    poller = new UsagePoller((limits) => api.set(['limits'], limits))
    const stop = poller.start()
    return () => {
      stop()
      poller = undefined
    }
  },
  fake: {
    'limits.refresh': () => {},
    'machine.switch': ({ id }, ctx) => {
      need(ctx.snap.machines[id], `machine ${id}`)
      ctx.write('machine.json', { id })
      for (const m of Object.values(ctx.snap.machines)) ctx.write(`machines/${m.id}.json`, { ...m, current: m.id === id })
    },
    'machine.connect': ({ host }, ctx) => {
      const id = host.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      ctx.write(`machines/${id}.json`, { id, name: host, kind: 'server', detail: 'just connected', online: true, current: false })
    },
    'remote.pair': ({ name }, ctx) => {
      const command = `squad devices add ${deviceName(name)} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBoardsFixtureKeyNotARealKey000000`
      ctx.write('settings.json', { ...settingsFile(ctx), remote: { ...ctx.snap.settings.remote, paired: true, pairCommand: command } })
    },
    'settings.set': ({ key, value }, ctx) => {
      const problem = settingKeyProblem(key)
      if (problem) fail('invalid-command', problem)
      setting(ctx, key, value)
    },
    'project.setVisible': ({ project, visible }, ctx) => {
      need(ctx.snap.projects[project], `project ${project}`)
      ctx.write('hidden-projects.json', { ids: hiddenIds(ctx.snap.settings.hiddenProjects ?? [], project, visible) })
    },
    'connection.connect': ({ kind, site, email }, ctx) => {
      const origin = kind === 'jira' ? normaliseJiraSite(site) : null
      if (kind === 'jira' && site !== undefined && !origin) fail('invalid-command', 'The Jira site is not a valid https address')
      writeConnection(ctx, kind, origin ? { state: 'connected', account: jiraSiteHost(origin), email: String(email ?? '') } : { state: 'connected' })
    },
    'connection.disconnect': ({ kind }, ctx) => writeConnection(ctx, kind, { state: 'none', account: '', email: undefined }),
    'connection.signin': ({ kind }, ctx) => writeConnection(ctx, kind, { state: 'connected' }),
    'team.invite': ({ name }, ctx) => {
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ctx.uid('m')
      const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0].toUpperCase()).join('')
      ctx.write(`settings/team/${id}.json`, { id, name, initials, role: 'Invited' })
    },
    'proposal.decide': ({ id, decision }, ctx) => {
      const p = need(ctx.snap.proposals[id], `proposal ${id}`) as RestProposal
      if (decision === 'approve') ctx.write(`proposals/${id}.json`, { ...p, status: 'approved', since: ctx.now() })
      else if (decision === 'undo') ctx.write(`proposals/${id}.json`, { ...p, status: 'open' })
      else ctx.write(`proposals/${id}.json`, { ...p, status: 'rejected' })
    },
    'archive.restore': ({ kind, id }, ctx) => {
      if (kind === 'project') ctx.write(`projects/${id}/project.json`, { ...need(ctx.snap.projects[id], `project ${id}`), archived: false })
      else if (kind === 'thread') ctx.write(`threads/${id}/thread.json`, { ...need(ctx.snap.threads[id], `thread ${id}`), archived: false })
      else if (kind === 'card') {
        const c = need(ctx.snap.cards[id], `card ${id}`)
        ctx.write(`projects/${c.project}/cards/${id}.json`, { ...c, state: 'done' })
      } else throw new Error(`unknown archive kind ${kind}`)
    },
    'archive.delete': ({ kind, id }, ctx) => {
      if (kind === 'thread') {
        ctx.remove(`threads/${id}/thread.json`)
        ctx.remove(`threads/${id}/messages.jsonl`)
      } else if (kind === 'card') ctx.remove(`projects/${need(ctx.snap.cards[id], `card ${id}`).project}/cards/${id}.json`)
      else throw new Error(`cannot delete ${kind}`)
    },
  },
  squad: {
    'limits.refresh': async () => poller?.refresh(OPEN_REFRESH_MS),
    'project.setVisible': async ({ project, visible }, c) => {
      need(c.snap.settings.projects?.[project], `project ${project}`)
      const { app } = c as RealCtx
      app.update((d) => void (d.hiddenProjects = hiddenIds(d.hiddenProjects, project, visible)))
    },
    'connection.connect': async ({ kind, token, site, email }, c) => {
      if (token !== undefined && jiraTokenProblem(token)) fail('invalid-command', jiraTokenProblem(token) as string)
      if (kind === 'jira' && token) return connectJira({ site, email, token }, c as RealCtx, (...a) => globalThis.fetch(...a))
      await recheck(kind)
    },
    'connection.disconnect': async ({ kind }, c) => {
      if (kind !== 'jira') fail('failed', `Sign out of ${kind} in a terminal`, 'connection.disconnect')
      await disconnectJira(c as RealCtx)
    },
    'connection.signin': async ({ kind }) => recheck(kind),
    'archive.restore': async ({ kind, id }, c) => {
      if (kind !== 'project') fail('missing-squad-command', `squad cannot restore a ${kind} yet`, 'archive.restore')
      await c.squad(['unarchive', id])
    },
  },
}
