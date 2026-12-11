import fs from 'node:fs'
import path from 'node:path'
import type { Connection } from '../../../shared/contract'
import { type TeamIssue, type TeamMr } from '../../../shared/contract-team'
import { fail, type LiveApi } from '../../source'
import { discoverRoot } from '../../squad/SquadSource'
import { listMrs, resolveRepo, writeMr, type MrWrite, type Repo } from './forge'
import { JiraAuthError, JiraClient, readJiraSettings, readJiraToken } from './jira'

const EVERY = 60000

const subsequence = (needle: string, hay: string): boolean => {
  let i = 0
  for (const ch of hay) if (ch === needle[i]) i++
  return i === needle.length
}

class TeamService {
  private api?: LiveApi
  private timer?: NodeJS.Timeout
  private busy = false
  private repos = new Map<string, Repo | null>()
  private mrs = new Map<string, TeamMr>()
  private jira = new Map<string, TeamIssue>()
  private client: JiraClient | null = null
  private cacheFile = process.env.FLAGSHIP_USER_DATA ? path.join(process.env.FLAGSHIP_USER_DATA, 'team-cache.json') : ''

  start(api: LiveApi): () => void {
    this.api = api
    this.seed()
    this.timer = setInterval(() => void this.refresh(), EVERY)
    void this.refresh()
    return () => clearInterval(this.timer)
  }

  private seed(): void {
    if (!this.cacheFile) return
    try {
      const c = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) as { jira: Record<string, TeamIssue>; mrs: Record<string, TeamMr> }
      this.jira = new Map(Object.entries(c.jira))
      this.mrs = new Map(Object.entries(c.mrs))
      this.publish('jira', this.jira)
      this.publish('mrs', this.mrs)
    } catch {
      return
    }
  }

  private save(): void {
    if (!this.cacheFile) return
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true })
      fs.writeFileSync(this.cacheFile, JSON.stringify({ jira: Object.fromEntries(this.jira), mrs: Object.fromEntries(this.mrs) }))
    } catch {
      return
    }
  }

  private publish(prefix: 'jira' | 'mrs', next: Map<string, unknown>): void {
    const api = this.api
    if (!api) return
    const old = api.snapshot()[prefix] as Record<string, unknown>
    for (const k of Object.keys(old)) if (!next.has(k)) api.set([prefix, k], undefined)
    for (const [k, v] of next) api.set([prefix, k], v)
  }

  private setConnection(state: Connection['state'], site: string, email = readJiraSettings().email): void {
    const account = site.replace(/^https:\/\//, '')
    this.api?.set(['settings', 'connections', 'jira'], { kind: 'jira', state, account, required: false, email } satisfies Connection)
  }

  async jiraConnected(site: string, email: string): Promise<void> {
    this.client = null
    this.setConnection('connected', site, email)
    void this.refreshJira()
  }

  jiraDisconnected(): void {
    this.client = null
    this.jira = new Map()
    this.publish('jira', this.jira)
    this.setConnection('none', '', '')
    this.save()
  }

  private async repo(project: string): Promise<Repo | null> {
    if (!this.repos.has(project)) {
      const p = this.api?.snapshot().projects[project]
      this.repos.set(project, await resolveRepo(project, p?.path ?? '', path.dirname(discoverRoot())))
    }
    return this.repos.get(project) ?? null
  }

  private projectOf(prefix: string, settings: Record<string, string>): string {
    if (settings[prefix]) return settings[prefix]
    const want = prefix.toLowerCase()
    const ids = Object.keys(this.api?.snapshot().projects ?? {})
    return ids.find((id) => subsequence(want, id.replace(/[^a-z]/g, ''))) ?? ''
  }

  private async connect(): Promise<JiraClient | null> {
    if (this.client) return this.client
    const cfg = readJiraSettings()
    const token = cfg.site && cfg.email ? await readJiraToken() : null
    if (!token) {
      this.setConnection('none', cfg.site)
      return null
    }
    this.client = new JiraClient(cfg, token)
    return this.client
  }

  async refresh(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      await Promise.all([this.refreshMrs(), this.refreshJira()])
      this.save()
    } finally {
      this.busy = false
    }
  }

  async refreshMrs(): Promise<void> {
    const ids = Object.keys(this.api?.snapshot().projects ?? {})
    const lists = await Promise.all(
      ids.map(async (id) => {
        const r = await this.repo(id)
        if (!r) return null
        try {
          return await listMrs(r, this.mrs)
        } catch {
          return [...this.mrs.values()].filter((m) => m.project === id)
        }
      }),
    )
    const next = new Map<string, TeamMr>()
    for (const l of lists) for (const m of l ?? []) next.set(m.id, m)
    this.mrs = next
    this.publish('mrs', next)
  }

  async refreshJira(): Promise<void> {
    const client = await this.connect()
    if (!client) return
    try {
      const cfg = readJiraSettings()
      const list = await client.list((prefix) => this.projectOf(prefix, cfg.projects))
      this.jira = new Map(list.map((i) => [i.key, i]))
      this.publish('jira', this.jira)
      this.setConnection('connected', cfg.site)
    } catch (e) {
      if (e instanceof JiraAuthError) {
        this.client = null
        this.setConnection('expired', readJiraSettings().site)
      }
    }
  }

  async jiraDo(fn: (c: JiraClient) => Promise<void>): Promise<void> {
    const c = await this.connect()
    if (!c) return fail('failed', 'Jira is not connected')
    try {
      await fn(c)
    } catch (e) {
      if (e instanceof JiraAuthError) this.client = null
      throw e
    }
    await this.refreshJira()
  }

  async mrDo(id: string, what: MrWrite, text?: string): Promise<void> {
    const m = this.mrs.get(id) ?? (this.api?.snapshot().mrs[id] as TeamMr | undefined)
    if (!m) return fail('not-found', `merge request ${id} not found`)
    const r = await this.repo(m.project)
    if (!r) return fail('failed', `${m.project} has no GitHub or GitLab remote`)
    await writeMr(r, m.number, what, text)
    await this.refreshMrs()
  }
}

export const team = new TeamService()
