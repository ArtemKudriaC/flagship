import fs from 'node:fs'
import path from 'node:path'
import { jiraStatusOf, type JiraLinkGroup, type JiraRef, type TeamIssue } from '../../../shared/contract-team'
import { adfToMarkdown } from './adf'
import { AttachmentCache, fetchAttachment, type AttachmentData } from './jira-attachment'
import { run } from './run'

export interface JiraSettings {
  site: string
  email: string
  projects: Record<string, string>
}

const readJson = (file: string): Record<string, unknown> => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

export function readJiraSettings(): JiraSettings {
  const dir = process.env.FLAGSHIP_USER_DATA
  const file = dir ? readJson(path.join(dir, 'settings.json')) : {}
  const app = (dir ? readJson(path.join(dir, 'app-state.json')).settings : undefined) as Record<string, unknown> | undefined
  const site = String(process.env.FLAGSHIP_JIRA_SITE ?? app?.jiraSite ?? file.jiraSite ?? '').replace(/\/+$/, '')
  return {
    site: /^https:\/\//.test(site) ? site : site ? `https://${site}` : '',
    email: String(process.env.FLAGSHIP_JIRA_EMAIL ?? app?.jiraEmail ?? file.jiraEmail ?? ''),
    projects: (file.jiraProjects as Record<string, string>) ?? {},
  }
}

export async function readJiraToken(): Promise<string | null> {
  try {
    const out = (await run('security', ['find-generic-password', '-s', 'Flagship', '-a', 'jira-token', '-w'], { timeout: 5000 })).trim()
    return out || null
  } catch {
    return null
  }
}

export class JiraAuthError extends Error {}

const adfDoc = (text: string) => ({
  type: 'doc',
  version: 1,
  content: text.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
})

interface RawRef {
  key: string
  fields?: { summary?: string; status?: { name?: string; statusCategory?: { key?: string } }; issuetype?: { name?: string } }
}

interface RawLink {
  type?: { inward?: string; outward?: string }
  inwardIssue?: RawRef
  outwardIssue?: RawRef
}

interface RawFile {
  id: string
  filename?: string
  mimeType?: string
  size?: number
}

interface JiraFields {
  summary: string
  status: { name: string; statusCategory: { key: string } }
  assignee?: { accountId: string; displayName: string } | null
  reporter?: { displayName: string } | null
  priority?: { name: string } | null
  project: { key: string }
  issuetype?: { name?: string } | null
  labels?: string[]
  duedate?: string | null
  created?: string
  updated?: string
  issuelinks?: RawLink[]
  parent?: RawRef | null
  subtasks?: RawRef[]
  components?: { name?: string }[]
  fixVersions?: { name?: string }[]
  attachment?: RawFile[]
  description?: unknown
  comment?: { comments?: { id: string; author?: { displayName?: string }; created: string; body: unknown }[] }
  timeoriginalestimate?: number | null
  customfield_10016?: number | null
  customfield_10020?: { name: string; state: string; endDate?: string }[] | null
}

const LIST_FIELDS = 'summary,status,assignee,reporter,priority,project,issuetype,labels,duedate,updated,issuelinks,customfield_10020'
const DETAIL_FIELDS = 'description,comment,components,fixVersions,parent,subtasks,attachment,created,timeoriginalestimate,customfield_10016'

const names = (list: { name?: string }[] | undefined): string[] | undefined => {
  const out = (list ?? []).map((x) => x.name ?? '').filter(Boolean)
  return out.length ? out : undefined
}

const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

export function refOf(r: RawRef): JiraRef {
  const status = r.fields?.status
  return compact({
    key: r.key,
    title: r.fields?.summary ?? '',
    status: status?.name ?? '',
    type: r.fields?.issuetype?.name,
    done: status?.statusCategory?.key === 'done' ? true : undefined,
  })
}

export function groupLinks(links: RawLink[] | undefined): JiraLinkGroup[] {
  const groups: JiraLinkGroup[] = []
  for (const l of links ?? []) {
    const outward = !!l.outwardIssue
    const other = l.outwardIssue ?? l.inwardIssue
    const relation = outward ? l.type?.outward : l.type?.inward
    if (!other?.key || !relation) continue
    const group = groups.find((g) => g.relation === relation) ?? groups[groups.push({ relation, issues: [] }) - 1]
    if (!group.issues.some((i) => i.key === other.key)) group.issues.push(refOf(other))
  }
  return groups
}

export function unresolvedBlockers(links: RawLink[] | undefined): string[] {
  return (links ?? []).flatMap((l) => (l.inwardIssue && /blocked by/i.test(l.type?.inward ?? '') && l.inwardIssue.fields?.status?.statusCategory?.key !== 'done' ? [l.inwardIssue.key] : []))
}

export function estimateOf(f: Pick<JiraFields, 'customfield_10016' | 'timeoriginalestimate'>): string | undefined {
  if (typeof f.customfield_10016 === 'number' && f.customfield_10016 > 0) return `${f.customfield_10016} ${f.customfield_10016 === 1 ? 'point' : 'points'}`
  const s = f.timeoriginalestimate
  if (typeof s !== 'number' || s <= 0) return undefined
  return s >= 28800 ? `${Math.round((s / 28800) * 10) / 10}d` : `${Math.max(1, Math.round(s / 3600))}h`
}

interface ListOpts {
  me: string
  projectOf: (prefix: string) => string
  site: string
  rank?: number
}

export function mapList(key: string, f: JiraFields, o: ListOpts): TeamIssue {
  const sprint = f.customfield_10020?.find((s) => s.state === 'active') ?? f.customfield_10020?.[0]
  const ends = sprint?.endDate ? new Date(sprint.endDate).toLocaleDateString('en-US', { weekday: 'long' }) : ''
  const blockedBy = unresolvedBlockers(f.issuelinks)
  return compact({
    key,
    title: f.summary,
    status: jiraStatusOf(f.status.name, f.status.statusCategory.key),
    assignee: f.assignee?.displayName ?? 'Unassigned',
    mine: f.assignee?.accountId === o.me,
    project: o.projectOf(f.project.key),
    priority: f.priority?.name ?? 'Medium',
    description: '',
    comments: [],
    rank: o.rank,
    sprint: sprint ? (ends ? `${sprint.name}, ends ${ends}` : sprint.name) : undefined,
    reporter: f.reporter?.displayName,
    url: `${o.site}/browse/${key}`,
    type: f.issuetype?.name || undefined,
    labels: f.labels?.length ? f.labels : undefined,
    due: f.duedate || undefined,
    updated: f.updated,
    blockedBy: blockedBy.length ? blockedBy : undefined,
  })
}

export function mapDetail(key: string, f: JiraFields, site: string): Partial<TeamIssue> {
  const files = (f.attachment ?? []).map((a) => ({ id: String(a.id), name: a.filename ?? 'attachment', mime: a.mimeType ?? '', size: a.size ?? 0 }))
  const ctx = { files: files.map((x) => ({ id: x.id, name: x.name })), openUrl: `${site}/browse/${key}` }
  const subtasks = (f.subtasks ?? []).map(refOf)
  const links = groupLinks(f.issuelinks)
  return compact({
    description: adfToMarkdown(f.description, ctx),
    comments: (f.comment?.comments ?? []).map((c) => ({ id: c.id, author: c.author?.displayName ?? 'Unknown', ts: c.created, text: adfToMarkdown(c.body, ctx) })),
    components: names(f.components),
    versions: names(f.fixVersions),
    parent: f.parent?.key ? refOf(f.parent) : undefined,
    subtasks: subtasks.length ? subtasks : undefined,
    links: links.length ? links : undefined,
    files: files.length ? files : undefined,
    estimate: estimateOf(f),
    created: f.created,
    detail: true,
  })
}

export class JiraClient {
  private myId?: string
  private media = new AttachmentCache()
  constructor(private cfg: JiraSettings, private token: string) {}

  private get authorization(): string {
    return `Basic ${Buffer.from(`${this.cfg.email}:${this.token}`).toString('base64')}`
  }

  private async call<T>(method: string, route: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.cfg.site}/rest/api/3/${route}`, {
      method,
      headers: {
        Authorization: this.authorization,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    })
    if (res.status === 401 || res.status === 403) throw new JiraAuthError('Jira rejected the sign-in')
    if (!res.ok) throw new Error(`Jira answered ${res.status}`)
    const text = await res.text()
    return (text ? JSON.parse(text) : undefined) as T
  }

  async myself(): Promise<string> {
    this.myId ??= (await this.call<{ accountId: string }>('GET', 'myself')).accountId
    return this.myId
  }

  async list(projectOf: (prefix: string) => string): Promise<TeamIssue[]> {
    type Page = { issues: { key: string; fields: JiraFields }[] }
    const open = '(statusCategory != Done OR resolutiondate >= -14d)'
    const search = (jql: string) => this.call<Page>('GET', `search/jql?jql=${encodeURIComponent(jql)}&maxResults=100&fields=${LIST_FIELDS}`)
    const [me, own, all] = await Promise.all([
      this.myself(),
      search(`assignee = currentUser() AND ${open} ORDER BY Rank ASC`),
      search(`${open} ORDER BY Rank ASC`),
    ])
    const seen = new Set<string>()
    const issues = [...own.issues, ...all.issues].filter((i) => !seen.has(i.key) && !!seen.add(i.key))
    return issues.map(({ key, fields }, rank) => mapList(key, fields, { me, projectOf, site: this.cfg.site, rank }))
  }

  async issue(key: string, projectOf: (prefix: string) => string): Promise<TeamIssue> {
    const [me, raw] = await Promise.all([this.myself(), this.call<{ key: string; fields: JiraFields }>('GET', `issue/${encodeURIComponent(key)}?fields=${LIST_FIELDS},${DETAIL_FIELDS}`)])
    return { ...mapList(raw.key, raw.fields, { me, projectOf, site: this.cfg.site }), ...mapDetail(raw.key, raw.fields, this.cfg.site) }
  }

  async attachment(id: string, thumb: boolean): Promise<AttachmentData> {
    const cacheKey = `${id}:${thumb ? 't' : 'c'}`
    const hit = this.media.get(cacheKey)
    if (hit) return hit
    const got = await fetchAttachment(this.cfg.site, this.authorization, id, thumb)
    this.media.set(cacheKey, got)
    return got
  }

  async assign(key: string, who: 'me' | 'none' | string): Promise<void> {
    let accountId: string | null
    if (who === 'none') accountId = null
    else if (who === 'me') accountId = await this.myself()
    else {
      const found = await this.call<{ accountId: string }[]>('GET', `user/assignable/search?issueKey=${encodeURIComponent(key)}&query=${encodeURIComponent(who)}`)
      if (!found[0]) throw new Error(`Jira has no assignable user named ${who}`)
      accountId = found[0].accountId
    }
    await this.call('PUT', `issue/${encodeURIComponent(key)}/assignee`, { accountId })
  }

  async comment(key: string, text: string): Promise<void> {
    await this.call('POST', `issue/${encodeURIComponent(key)}/comment`, { body: adfDoc(text) })
  }

  async priority(key: string, name: string): Promise<void> {
    await this.call('PUT', `issue/${encodeURIComponent(key)}`, { fields: { priority: { name } } })
  }

  async transition(key: string, status: string): Promise<void> {
    const { transitions } = await this.call<{ transitions: { id: string; to: { name: string; statusCategory: { key: string } } }[] }>('GET', `issue/${encodeURIComponent(key)}/transitions`)
    const t = transitions.find((x) => jiraStatusOf(x.to.name, x.to.statusCategory.key) === status)
    if (!t) throw new Error(`Jira has no way to move ${key} to ${status}`)
    await this.call('POST', `issue/${encodeURIComponent(key)}/transitions`, { transition: { id: t.id } })
  }
}
