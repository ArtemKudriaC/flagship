import fs from 'node:fs'
import path from 'node:path'
import type { Connection } from '../../../shared/contract'
import { type TeamIssue, type TeamMr } from '../../../shared/contract-team'
import { fail, type LiveApi } from '../../source'
import { discoverRoot } from '../../squad/SquadSource'
import { listMrs, resolveRepo, writeMr, type MrWrite, type Repo } from './forge'
import { JiraAuthError, JiraClient, readJiraSettings, readJiraToken } from './jira'
import { AttachmentError, type AttachmentData } from './jira-attachment'

const EVERY = 60000
const KEEP_OPEN = 12

const subsequence = (needle: string, hay: string): boolean => {
  let i = 0
  for (const ch of hay) if (ch === needle[i]) i++
  return i === needle.length
}

const detailOf = (i: TeamIssue): Partial<TeamIssue> => ({
  description: i.description, comments: i.comments, components: i.components, versions: i.versions, parent: i.parent, subtasks: i.subtasks,
  links: i.links, files: i.files, estimate: i.estimate, created: i.created, detail: true,
})

class TeamService {
  private api?: LiveApi
  private timer?: NodeJS.Timeout
  private busy = false
  private repos = new Map<string, Repo | null>()
  private mrs = new Map<string, TeamMr>()
  private jira = new Map<string, TeamIssue>()
  private client: JiraClient | null = null
  private opened = new Map<string, TeamIssue>()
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
    this.opened = new Map()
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
      const projectOf = (prefix: string) => this.projectOf(prefix, cfg.projects)
      const list = await client.list(projectOf)
      const fresh = new Map(list.map((i) => [i.key, i]))
      await Promise.all(
        [...this.opened].map(async ([key, seen]) => {
          const now = fresh.get(key)
          if (!now || now.updated === seen.updated) return
          try {
            this.opened.set(key, await client.issue(key, projectOf))
          } catch (e) {
            if (e instanceof JiraAuthError) throw e
          }
        }),
      )
      this.jira = this.withOpened(fresh)
      this.publish('jira', this.jira)
      this.setConnection('connected', cfg.site)
    } catch (e) {
      if (e instanceof JiraAuthError) {
        this.client = null
        this.setConnection('expired', readJiraSettings().site)
      }
    }
  }

  private withOpened(list: Map<string, TeamIssue>): Map<string, TeamIssue> {
    const out = new Map(list)
    for (const [key, full] of this.opened) {
      const base = out.get(key)
      out.set(key, base ? { ...base, ...detailOf(full), rank: base.rank } : full)
    }
    return out
  }

  async openIssue(key: string): Promise<TeamIssue | null> {
    const client = await this.connect()
    if (!client) return null
    const cfg = readJiraSettings()
    try {
      const full = await client.issue(key, (prefix) => this.projectOf(prefix, cfg.projects))
      this.opened.delete(key)
      this.opened.set(key, full)
      while (this.opened.size > KEEP_OPEN) this.opened.delete(this.opened.keys().next().value as string)
      this.jira = this.withOpened(this.jira)
      this.publish('jira', this.jira)
      return full
    } catch (e) {
      if (e instanceof JiraAuthError) {
        this.client = null
        this.setConnection('expired', cfg.site)
      }
      return fail('failed', e instanceof JiraAuthError ? 'Jira rejected the sign-in' : `Jira could not load ${key}`)
    }
  }

  async descriptionOf(key: string, known: string): Promise<string> {
    if (known) return known
    const full = await this.openIssue(key).catch(() => null)
    return full?.description ?? known
  }

  async attachment(id: string, thumb: boolean): Promise<AttachmentData> {
    const client = await this.connect()
    if (!client) return fail('failed', 'Jira is not connected')
    try {
      return await client.attachment(id, thumb)
    } catch (e) {
      return fail('failed', e instanceof AttachmentError ? e.message : 'Jira did not return this attachment')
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
