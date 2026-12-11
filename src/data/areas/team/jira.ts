import fs from 'node:fs'
import path from 'node:path'
import { jiraStatusOf, type TeamIssue } from '../../../shared/contract-team'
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

interface Adf {
  type?: string
  text?: string
  content?: Adf[]
}

function adfText(n: Adf | string | null | undefined): string {
  if (!n) return ''
  if (typeof n === 'string') return n
  if (n.text) return n.text
  const inner = (n.content ?? []).map(adfText).join(n.type === 'doc' || n.type === 'bulletList' || n.type === 'orderedList' ? '\n' : '')
  return n.type === 'paragraph' || n.type === 'heading' ? `${inner}\n`.replace(/\n+$/, '\n') : inner
}

const adfDoc = (text: string) => ({
  type: 'doc',
  version: 1,
  content: text.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
})

interface JiraFields {
  summary: string
  status: { name: string; statusCategory: { key: string } }
  assignee: { accountId: string; displayName: string } | null
  reporter: { displayName: string } | null
  priority: { name: string } | null
  project: { key: string }
  description: Adf | null
  comment: { comments: { id: string; author: { displayName: string }; created: string; body: Adf }[] }
  customfield_10020?: { name: string; state: string; endDate?: string }[] | null
}

const FIELDS = 'summary,status,assignee,reporter,priority,project,description,comment,customfield_10020'

export class JiraClient {
  private myId?: string
  constructor(private cfg: JiraSettings, private token: string) {}

  private async call<T>(method: string, route: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.cfg.site}/rest/api/3/${route}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.cfg.email}:${this.token}`).toString('base64')}`,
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
    const search = (jql: string) => this.call<Page>('GET', `search/jql?jql=${encodeURIComponent(jql)}&maxResults=100&fields=${FIELDS}`)
    const [me, own, all] = await Promise.all([
      this.myself(),
      search(`assignee = currentUser() AND ${open} ORDER BY Rank ASC`),
      search(`${open} ORDER BY Rank ASC`),
    ])
    const seen = new Set<string>()
    const issues = [...own.issues, ...all.issues].filter((i) => !seen.has(i.key) && !!seen.add(i.key))
    return issues.map(({ key, fields: f }, i) => {
      const sprint = f.customfield_10020?.find((s) => s.state === 'active') ?? f.customfield_10020?.[0]
      const ends = sprint?.endDate ? new Date(sprint.endDate).toLocaleDateString('en-US', { weekday: 'long' }) : ''
      return {
        key,
        title: f.summary,
        status: jiraStatusOf(f.status.name, f.status.statusCategory.key),
        assignee: f.assignee?.displayName ?? 'Unassigned',
        mine: f.assignee?.accountId === me,
        project: projectOf(f.project.key),
        priority: f.priority?.name ?? 'Medium',
        description: adfText(f.description).trim(),
        comments: f.comment.comments.map((c) => ({ id: c.id, author: c.author.displayName, ts: c.created, text: adfText(c.body).trim() })),
        rank: i,
        sprint: sprint ? (ends ? `${sprint.name}, ends ${ends}` : sprint.name) : undefined,
        reporter: f.reporter?.displayName,
        url: `${this.cfg.site}/browse/${key}`,
      }
    })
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
