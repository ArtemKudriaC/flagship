import fs from 'node:fs'
import path from 'node:path'
import type { MrCheck, MrFile, TeamMr } from '../../../shared/contract-team'
import { pool, run, runJson } from './run'

export interface Repo {
  project: string
  dir: string
  forge: 'github' | 'gitlab'
}

export const hostOf = (url: string): string => url.match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)[:/]/i)?.[1] ?? ''

export async function resolveRepo(project: string, projectPath: string, workspace: string): Promise<Repo | null> {
  const dir = projectPath && fs.existsSync(projectPath) ? projectPath : path.join(workspace, project)
  if (!fs.existsSync(dir)) return null
  try {
    const url = (await run('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 5000 })).trim()
    const host = hostOf(url)
    if (host === 'github.com') return { project, dir, forge: 'github' }
    if (/gitlab/.test(host)) return { project, dir, forge: 'gitlab' }
  } catch {
    return null
  }
  return null
}

const bin = (r: Repo) => (r.forge === 'github' ? 'gh' : 'glab')
const mine = new Map<string, Promise<string>>()

function me(r: Repo): Promise<string> {
  let p = mine.get(r.forge)
  if (!p) {
    p =
      r.forge === 'github'
        ? run('gh', ['api', 'user', '--jq', '.login'], { cwd: r.dir }).then((s) => s.trim())
        : runJson<{ username: string }>('glab', ['api', 'user'], { cwd: r.dir }).then((u) => u.username)
    p.catch(() => mine.delete(r.forge))
    mine.set(r.forge, p)
  }
  return p
}

const worst = (checks: MrCheck[]): TeamMr['ci'] =>
  checks.some((c) => c.state === 'failed') ? 'failed' : checks.some((c) => c.state === 'running') ? 'running' : 'passed'

function classify(m: Pick<TeamMr, 'ci' | 'review' | 'state'>, isMine: boolean, draft: boolean): Pick<TeamMr, 'waits' | 'label'> {
  if (m.state === 'open' && !isMine && !draft && m.review === 'none') {
    const waits = m.ci === 'passed' ? 'approve' : 'review'
    return { waits, label: waits }
  }
  if (m.ci === 'failed') return { label: 'CI failed' }
  if (m.review === 'changes') return { label: 'changes asked' }
  if (m.review === 'approved') return { label: 'approved' }
  return { label: 'in review' }
}

const clip = (s: unknown, n = 4000): string => String(s ?? '').slice(0, n)

interface GhPr {
  number: number
  title: string
  author: { login: string; name?: string }
  headRefName: string
  baseRefName: string
  updatedAt: string
  isDraft: boolean
  reviewDecision: string
  statusCheckRollup: { __typename: string; name?: string; context?: string; status?: string; state?: string; conclusion?: string; detailsUrl?: string; targetUrl?: string }[]
  url: string
  body: string
  comments: { id: string; author: { login: string }; body: string; createdAt: string }[]
  files: { path: string; additions: number; deletions: number }[]
}

const GH_FIELDS = 'number,title,author,headRefName,baseRefName,updatedAt,isDraft,reviewDecision,statusCheckRollup,url,body,comments,files'

async function listGithub(r: Repo): Promise<TeamMr[]> {
  const [login, prs] = await Promise.all([
    me(r),
    runJson<GhPr[]>('gh', ['pr', 'list', '--state', 'open', '--limit', '40', '--json', GH_FIELDS], { cwd: r.dir }),
  ])
  return prs.map((p) => {
    const byName = new Map<string, MrCheck>()
    for (const c of p.statusCheckRollup ?? []) {
      const name = c.name ?? c.context ?? 'check'
      const state: MrCheck['state'] =
        c.__typename === 'StatusContext'
          ? c.state === 'SUCCESS' ? 'passed' : c.state === 'PENDING' || c.state === 'EXPECTED' ? 'running' : 'failed'
          : c.status !== 'COMPLETED' ? 'running' : ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.conclusion ?? '') ? 'passed' : 'failed'
      byName.set(name, { name, state, url: c.detailsUrl ?? c.targetUrl })
    }
    const checks = [...byName.values()]
    const base = {
      ci: worst(checks),
      review: p.reviewDecision === 'APPROVED' ? 'approved' : p.reviewDecision === 'CHANGES_REQUESTED' ? 'changes' : 'none',
      state: 'open',
    } as const
    const isMine = p.author.login === login
    return {
      id: `${r.project}-${p.number}`,
      project: r.project,
      number: p.number,
      forge: 'github',
      title: p.title,
      author: p.author.name || p.author.login,
      branch: p.headRefName,
      base: p.baseRefName,
      description: clip(p.body),
      comments: (p.comments ?? []).map((c) => ({ id: String(c.id), author: c.author?.login ?? '', ts: c.createdAt, text: clip(c.body, 2000) })),
      checks,
      files: (p.files ?? []).map((f): MrFile => ({ path: f.path, added: f.additions, removed: f.deletions })),
      updatedAt: p.updatedAt,
      mine: isMine,
      url: p.url,
      ...base,
      ...classify(base, isMine, p.isDraft),
    }
  })
}

interface GlMr {
  iid: number
  title: string
  author: { name: string; username: string }
  source_branch: string
  target_branch: string
  updated_at: string
  draft: boolean
  web_url: string
  description: string
  detailed_merge_status: string
  head_pipeline?: { id: number; status: string } | null
}

const glState = (s: string): MrCheck['state'] =>
  ['success', 'skipped', 'manual'].includes(s) ? 'passed' : ['failed', 'canceled'].includes(s) ? 'failed' : 'running'

async function glDetail(r: Repo, m: GlMr) {
  const api = <T>(p: string) => runJson<T>('glab', ['api', `projects/:id/merge_requests/${m.iid}/${p}`], { cwd: r.dir })
  const [notes, diffs, approvals, jobs] = await Promise.all([
    api<{ id: number; author: { name: string }; body: string; created_at: string; system: boolean }[]>('notes?sort=asc&per_page=30').catch(() => []),
    api<{ new_path: string; diff: string }[]>('diffs?per_page=100').catch(() => []),
    api<{ approved_by: unknown[] }>('approvals').catch(() => ({ approved_by: [] })),
    m.head_pipeline
      ? runJson<{ name: string; status: string; web_url: string }[]>('glab', ['api', `projects/:id/pipelines/${m.head_pipeline.id}/jobs?per_page=30`], { cwd: r.dir }).catch(() => [])
      : Promise.resolve([]),
  ])
  return {
    comments: notes.filter((n) => !n.system).map((n) => ({ id: String(n.id), author: n.author.name, ts: n.created_at, text: clip(n.body, 2000) })),
    files: diffs.map((d): MrFile => {
      const lines = d.diff.split('\n')
      return { path: d.new_path, added: lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length, removed: lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length }
    }),
    approved: approvals.approved_by.length > 0,
    checks: jobs.map((j): MrCheck => ({ name: j.name, state: glState(j.status), url: j.web_url })),
  }
}

async function listGitlab(r: Repo, prev: Map<string, TeamMr>): Promise<TeamMr[]> {
  const [user, mrs] = await Promise.all([
    me(r),
    runJson<GlMr[]>('glab', ['api', 'projects/:id/merge_requests?state=opened&per_page=30&order_by=updated_at'], { cwd: r.dir }),
  ])
  return pool(mrs, 3, async (m) => {
    const id = `${r.project}-${m.iid}`
    const old = prev.get(id)
    const same = old && old.updatedAt === m.updated_at ? old : null
    const d = same ? null : await glDetail(r, m)
    const checks = d?.checks ?? same?.checks ?? []
    const base = {
      ci: m.head_pipeline ? glState(m.head_pipeline.status) : worst(checks),
      review: m.detailed_merge_status === 'requested_changes' ? 'changes' : d ? (d.approved ? 'approved' : 'none') : (same?.review ?? 'none'),
      state: 'open',
    } as const
    const isMine = m.author.username === user
    return {
      id,
      project: r.project,
      number: m.iid,
      forge: 'gitlab',
      title: m.title,
      author: m.author.name,
      branch: m.source_branch,
      base: m.target_branch,
      description: clip(m.description),
      comments: d?.comments ?? same?.comments ?? [],
      checks,
      files: d?.files ?? same?.files ?? [],
      updatedAt: m.updated_at,
      mine: isMine,
      url: m.web_url,
      ...base,
      ...classify(base, isMine, m.draft),
    }
  })
}

export const listMrs = (r: Repo, prev: Map<string, TeamMr>): Promise<TeamMr[]> => (r.forge === 'github' ? listGithub(r) : listGitlab(r, prev))

const STILL_DRAFT = /is still a draft/i

export type MrWrite = 'approve' | 'requestChanges' | 'merge' | 'comment'

export function writeMr(r: Repo, number: number, what: MrWrite, text = ''): Promise<string> {
  const n = String(number)
  const github: Record<MrWrite, string[]> = {
    approve: ['pr', 'review', n, '--approve'],
    requestChanges: ['pr', 'review', n, '--request-changes', '--body', text || 'Changes requested.'],
    merge: ['pr', 'merge', n, '--squash'],
    comment: ['pr', 'comment', n, '--body', text],
  }
  const gitlab: Record<MrWrite, string[]> = {
    approve: ['mr', 'approve', n],
    requestChanges: ['mr', 'note', n, '--message', text || 'Changes requested.'],
    merge: ['mr', 'merge', n, '--yes'],
    comment: ['mr', 'note', n, '--message', text],
  }
  const go = () => run(bin(r), (r.forge === 'github' ? github : gitlab)[what], { cwd: r.dir })
  if (what !== 'merge') return go()
  return go().catch(async (e: unknown) => {
    if (!STILL_DRAFT.test(e instanceof Error ? e.message : String(e))) throw e
    await run(bin(r), r.forge === 'github' ? ['pr', 'ready', n] : ['mr', 'update', n, '--ready'], { cwd: r.dir })
    return go().catch((again: unknown) => {
      throw new Error(`It was a draft and is now marked ready, but the merge failed: ${again instanceof Error ? again.message : String(again)}`)
    })
  })
}
