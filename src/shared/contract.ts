import type { FolderInfo, MergePolicy, TaskSource } from './contract-projects'
import type { CardDetail } from './contract-cards'
import type { ChiefAction, ChiefDraft, ChiefNext } from './contract-chief'
import type { ImproveSummary } from './contract-rest'
import { jiraEmailProblem, normaliseJiraSite } from './jira-site'

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type Risk = 'low' | 'medium' | 'high'
export type Shape = 'circle' | 'blob' | 'squircle' | 'square'
export type LeadIcon = 'working' | 'approve' | 'question' | 'failed' | 'stopped' | 'idle' | 'asleep'
export type CardState =
  | 'queued' | 'running' | 'checks' | 'waiting' | 'review' | 'done' | 'failed' | 'held' | 'archived'
export type Blocker = 'ready' | 'after' | 'files' | 'limit'

export interface Project {
  id: string
  name: string
  mark: { color: string; shape: Shape }
  path: string
  archived: boolean
  machine: string
  order: number
  plan: { perDay: number; mainGreen: boolean }
  noHistory?: boolean
}

export interface Lead {
  project: string
  model: string
  effort: Effort
  state: 'working' | 'waiting' | 'blocked' | 'idle' | 'asleep' | 'stopped'
  status: { icon: LeadIcon; text: string }
  now: string
  nowAt?: string
  lastActive?: string
  workers: { running: number; max: number }
  sources: string[]
  name?: string
  since?: string
  tests?: string
  merges?: MergePolicy
  rounds?: number
  taskSources?: TaskSource[]
}

export interface Check {
  text: string
  state: 'met' | 'partial' | 'open'
  note?: string
}

export interface ReviewComment {
  id: string
  author: string
  text: string
  file?: string
  resolved: boolean
  at?: string
  fix?: string
}

export interface ReviewData {
  reviewer: string
  round: number
  maxRounds: number
  mr: { id: string; url: string; ci: 'passed' | 'running' | 'failed'; description: string; before?: string; after?: string }
  comments: ReviewComment[]
  mergeNote?: string
}

export interface Card {
  key: string
  project: string
  title: string
  state: CardState
  blocker: Blocker
  risk: Risk
  effort: Effort
  jira?: string
  deps: string[]
  sharedFiles: string[]
  body: string
  checks: Check[]
  progress?: { label: string; pct: number }
  worker?: string
  note?: string
  age?: string
  mr?: string
  source?: string
  review?: ReviewData
  activity: { ts: string; who: string; text: string; code?: string; say?: string }[]
  doneAt?: string
  short?: string
  detail?: CardDetail
}

export interface Ask {
  id: string
  project: string
  kind: 'approve' | 'question' | 'secret' | 'stuck'
  title: string
  detail: string
  card?: string
  options: string[]
  default?: string
  risk: Risk
  createdAt: string
  status: 'open' | 'answered' | 'approved' | 'rejected' | 'deferred'
  actions: ('approve' | 'rework' | 'reject' | 'defer')[]
}

export interface Attachment {
  id: string
  name: string
  kind: 'image' | 'pdf' | 'table'
  size: string
  pages?: number
  rows?: string[][]
}

export interface Message {
  id: string
  n: number
  ts: string
  author: string
  text: string
  attachments: Attachment[]
  cards: string[]
  question?: boolean
}

export interface Thread {
  id: string
  kind: 'lead' | 'topic' | 'group' | 'card'
  project?: string
  title: string
  members: string[]
  defaultResponder?: string
  archived: boolean
  unread: number
  updatedAt: string
}

export interface ChiefMessage {
  id: string
  n: number
  ts: string
  author: 'owner' | 'chief'
  text: string
  steps: string[]
  actions: ChiefAction[]
  pending?: boolean
  muted?: boolean
  draft?: ChiefDraft
  next?: ChiefNext[]
}

export interface ChiefConversation {
  id: string
  title: string
  updatedAt: string
  messages: Record<string, ChiefMessage>
  draft?: { id: string; to: string[]; text: string }
}

export interface Machine {
  id: string
  name: string
  kind: 'mac' | 'server'
  detail: string
  online: boolean
  current: boolean
}

export interface Limits {
  percentLeft: number
  state: 'ok' | 'low' | 'used'
  refill: string
  startsLeft: number
  unknown?: boolean
  windows: { label: string; percentLeft: number; resets: string }[]
}

export interface Connection {
  kind: 'claude' | 'github' | 'gitlab' | 'jira'
  state: 'connected' | 'expired' | 'none'
  account: string
  required: boolean
  email?: string
}

export interface Member { id: string; name: string; initials: string; role: string }

export interface SettingsProject {
  id: string
  name: string
  mark: { color: string; shape: Shape }
  state: string
  order: number
  hidden: boolean
}

export const CHIEF_GOALS_MAX = 4000

export interface ChiefSettings {
  enabled: boolean
  wakeMinutes: number
  memory: boolean
  timeoutSeconds: number
  goals: string
  notes: string[]
  canPickModel: boolean
}

export const VOICE_LANGUAGES = ['auto', 'en', 'ru', 'uk'] as const

export interface VoiceModel {
  state: 'ready' | 'missing' | 'downloading' | 'failed'
  source: 'cue' | 'flagship' | 'env' | 'none'
  bytes: number
  total: number
  error?: string
  helperMissing?: boolean
}

export interface RemoteSettings {
  on: boolean
  host: string
  user: string
  paired: boolean
  offline: boolean
  pairCommand?: string
}

export interface Settings {
  firstRun: boolean
  archiveAfterDays: number
  connections: Record<string, Connection>
  team: Record<string, Member>
  thisMac: { name: string; workers: number; version: string }
  links: { label: string; url: string }[]
  jira?: { filter?: string; project?: string }
  hiddenProjects?: string[]
  projects?: Record<string, SettingsProject>
  voice?: VoiceModel
  voiceLanguage?: string
  chief?: ChiefSettings
  remote?: RemoteSettings
}

export interface JiraIssue {
  key: string
  title: string
  status: string
  assignee: string
  project: string
  priority: string
  description: string
  comments: { id: string; author: string; ts: string; text: string }[]
  takenBy?: string
  sentToWork?: boolean
}

export interface MergeRequest {
  id: string
  project: string
  title: string
  author: string
  state: 'open' | 'merged' | 'closed'
  ci: 'passed' | 'running' | 'failed'
  review: 'none' | 'approved' | 'changes'
  description: string
  comments: { id: string; author: string; ts: string; text: string }[]
  updatedAt: string
}

export interface Proposal {
  id: string
  title: string
  why: string
  evidence: string
  status: 'open' | 'approved' | 'rejected'
}

export interface Snapshot {
  rev: number
  machine: string
  machines: Record<string, Machine>
  projects: Record<string, Project>
  leads: Record<string, Lead>
  cards: Record<string, Card>
  queue: Record<string, string[]>
  asks: Record<string, Ask>
  threads: Record<string, Thread>
  messages: Record<string, Record<string, Message>>
  limits: Limits
  settings: Settings
  jira: Record<string, JiraIssue>
  mrs: Record<string, MergeRequest>
  proposals: Record<string, Proposal>
  chief: Record<string, ChiefConversation>
  folders: Record<string, FolderInfo>
  improve?: ImproveSummary
  live?: Record<string, LeadLive>
}

export function emptySnapshot(): Snapshot {
  return {
    rev: 0, machine: 'mac', machines: {}, projects: {}, leads: {}, cards: {}, queue: {}, asks: {}, threads: {},
    messages: {},
    limits: { percentLeft: 100, state: 'ok', refill: '', startsLeft: 0, windows: [] },
    settings: {
      firstRun: false, archiveAfterDays: 7, connections: {}, team: {},
      thisMac: { name: 'This Mac', workers: 6, version: '' }, links: [],
    },
    jira: {}, mrs: {}, proposals: {}, chief: {}, folders: {},
  }
}

export interface Op { p: string[]; v?: unknown; d?: 1 }
export const removal = (p: string[]): Op => ({ p, d: 1 })
export interface Patch { rev: number; ops: Op[] }

export const COMMANDS = {
  'lead.start': { project: 's' },
  'lead.stop': { project: 's' },
  'lead.settings': { project: 's', model: 's?', effort: 's?', workers: 'n?', name: 's?', tests: 's?', merges: 's?', rounds: 'n?', sources: 'a?' },
  'lead.tell': { project: 's', text: 's', thread: 's?', attachments: 'o?' },
  'project.add': { path: 's', name: 's?' },
  'project.inspect': { path: 's' },
  'project.archive': { project: 's' },
  'project.unarchive': { project: 's' },
  'project.setVisible': { project: 's', visible: 'b' },
  'card.create': { project: 's', title: 's', body: 's?', effort: 's?', jira: 's?', risk: 's?', hold: 'b?' },
  'card.archive': { key: 's' },
  'card.update': { key: 's', title: 's?', body: 's?', effort: 's?' },
  'card.delete': { key: 's' },
  'card.hold': { key: 's' },
  'card.release': { key: 's' },
  'card.moveToEnd': { key: 's' },
  'card.reorder': { project: 's', order: 'a' },
  'card.setDeps': { key: 's', deps: 'a' },
  'card.sendToMachine': { key: 's', machine: 's' },
  'card.stop': { key: 's' },
  'card.restore': { key: 's' },
  'ask.answer': { id: 's', text: 's' },
  'ask.dismiss': { id: 's' },
  'ask.decide': { id: 's', decision: 's', feedback: 's?' },
  'thread.create': { title: 's', kind: 's', members: 'a?', defaultResponder: 's?', project: 's?', id: 's?' },
  'thread.addLead': { id: 's', project: 's' },
  'thread.setResponder': { id: 's', project: 's' },
  'attachment.open': { thread: 's', id: 's', save: 'b?' },
  'attachment.preview': { path: 's' },
  'lead.live': { project: 's' },
  'lead.interrupt': { project: 's' },
  'secret.store': { id: 's' },
  'secret.useSaved': { id: 's' },
  'thread.rename': { id: 's', title: 's' },
  'thread.archive': { id: 's' },
  'thread.restore': { id: 's' },
  'thread.delete': { id: 's' },
  'thread.post': { thread: 's', text: 's', attachments: 'o?', to: 's?' },
  'thread.read': { id: 's' },
  'chief.send': { conversation: 's?', id: 's?', text: 's', model: 's?', effort: 's?', attachments: 'o?' },
  'chief.confirm': { conversation: 's', draft: 's', text: 's?' },
  'chief.discard': { conversation: 's', draft: 's' },
  'chief.new': { id: 's?' },
  'chief.loadSettings': {},
  'chief.setGoals': { text: 's' },
  'chief.clearGoals': {},
  'chief.forget': { n: 'n', text: 's' },
  'chief.clearMemory': {},
  'voice.transcribe': { pcm: 'o', rate: 'n' },
  'voice.download': {},
  'voice.cancelDownload': {},
  'voice.removeModel': {},
  'limits.refresh': {},
  'machine.switch': { id: 's' },
  'machine.connect': { host: 's', user: 's?' },
  'remote.pair': { name: 's' },
  'settings.set': { key: 's', value: 'o' },
  'connection.connect': { kind: 's', token: 's?', site: 's?', email: 's?' },
  'connection.disconnect': { kind: 's' },
  'connection.signin': { kind: 's' },
  'jira.take': { key: 's' },
  'jira.sendToWork': { key: 's', project: 's?' },
  'jira.comment': { key: 's', text: 's' },
  'jira.transition': { key: 's', status: 's' },
  'jira.assign': { key: 's', assignee: 's' },
  'jira.priority': { key: 's', priority: 's' },
  'jira.open': { key: 's' },
  'jira.attachment': { id: 's', thumb: 'b?' },
  'mr.approve': { id: 's' },
  'mr.requestChanges': { id: 's', text: 's?' },
  'mr.merge': { id: 's' },
  'mr.comment': { id: 's', text: 's' },
  'team.invite': { name: 's' },
  'proposal.decide': { id: 's', decision: 's' },
  'archive.restore': { kind: 's', id: 's' },
  'archive.delete': { kind: 's', id: 's' },
  'test.setScenario': { name: 's' },
} as const

export type CommandName = keyof typeof COMMANDS
export interface Command { name: CommandName; args: Record<string, unknown> }

export type ErrorCode = 'missing-squad-command' | 'invalid-command' | 'failed' | 'not-found' | 'voice-model-missing' | 'only-this-mac' | 'read-only' | 'unreachable' | 'not-served-remotely'
export interface CommandError { code: ErrorCode; message: string; command?: string }

export function isErr(x: Command | CommandError): x is CommandError {
  return 'code' in x
}

export const SETTING_KEYS = ['firstRun', 'archiveAfterDays', 'pushToPhone', 'thisMac', 'links', 'jira', 'voiceLanguage'] as const

export const settingKeyProblem = (key: unknown): string | null =>
  typeof key === 'string' && (SETTING_KEYS as readonly string[]).includes(key) ? null : 'that setting does not exist'

export const JIRA_TOKEN_MAX = 500

export const jiraTokenProblem = (token: unknown): string | null => {
  if (typeof token !== 'string' || !token) return 'the Jira token is empty'
  if (token.length > JIRA_TOKEN_MAX) return `the Jira token is longer than ${JIRA_TOKEN_MAX} characters`
  if (/[\u0000-\u001f\u007f-\u009f]/.test(token)) return 'the Jira token has a control character'
  return null
}

export function validateCommand(c: unknown): Command | CommandError {
  const bad = (message: string): CommandError => ({ code: 'invalid-command', message })
  if (!c || typeof c !== 'object') return bad('command must be an object')
  const { name, args } = c as { name?: unknown; args?: unknown }
  if (typeof name !== 'string' || !Object.hasOwn(COMMANDS, name)) return bad(`unknown command ${String(name)}`)
  if (!args || typeof args !== 'object' || Array.isArray(args)) return bad('args must be an object')
  const spec = COMMANDS[name as CommandName] as Record<string, string>
  const a = args as Record<string, unknown>
  for (const k of Object.keys(a)) if (!(k in spec)) return bad(`${name}: unexpected arg ${k}`)
  for (const [k, t] of Object.entries(spec)) {
    const optional = t.endsWith('?')
    const kind = t[0]
    const v = a[k]
    if (v === undefined || v === null) {
      if (optional) continue
      return bad(`${name}: missing arg ${k}`)
    }
    const ok =
      kind === 's' ? typeof v === 'string' && v.length < 20000
      : kind === 'n' ? typeof v === 'number' && Number.isFinite(v)
      : kind === 'b' ? typeof v === 'boolean'
      : kind === 'a' ? Array.isArray(v) && v.length < 5000 && v.every((x) => typeof x === 'string')
      : typeof v === 'object' || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    if (!ok) return bad(`${name}: arg ${k} has the wrong type`)
  }
  if (name === 'settings.set') {
    const problem = settingKeyProblem(a.key)
    if (problem) return bad(problem)
    if (a.key === 'voiceLanguage' && !(VOICE_LANGUAGES as readonly unknown[]).includes(a.value)) return bad('the voice language is auto, en, ru or uk')
  }
  if (name === 'jira.open' && !/^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/.test(String(a.key))) return bad('jira.open: the key is an issue key such as ABC-123')
  if (name === 'jira.attachment' && !/^\d{1,18}$/.test(String(a.id))) return bad('jira.attachment: the id is a number')
  if (name === 'connection.connect' && typeof a.token === 'string') {
    const problem = jiraTokenProblem(a.token)
    if (problem) return bad(problem)
    if (normaliseJiraSite(a.site) === null) return bad('the Jira site is not a valid https address')
    const emailProblem = jiraEmailProblem(a.email)
    if (emailProblem) return bad(emailProblem)
  }
  return { name: name as CommandName, args: a }
}

export type ToData =
  | { t: 'hello' }
  | { t: 'cmd'; id: number; cmd: Command }
export type ToRenderer =
  | { t: 'snapshot'; snap: Snapshot; cached: boolean }
  | { t: 'patch'; patch: Patch }
  | { t: 'result'; id: number; ok: true; data?: unknown }
  | { t: 'result'; id: number; ok: false; error: CommandError }

export interface LiveTodo { id: string; text: string; status: 'pending' | 'in_progress' | 'completed' }
export interface LeadLive { steps: { ts: string; text: string }[]; text: string; done: boolean; turn?: string; todos?: LiveTodo[]; stream?: boolean }
export const IDLE_LIVE: LeadLive = { steps: [], text: '', done: true }

export function toLive(raw: unknown): LeadLive {
  const r = (raw ?? {}) as Record<string, unknown>
  const steps = Array.isArray(r.steps) ? r.steps.slice(-50).map((x) => ({ ts: String((x as Record<string, unknown>)?.ts ?? ''), text: String((x as Record<string, unknown>)?.text ?? '') })).filter((x) => x.text) : []
  const todos = Array.isArray(r.todos)
    ? r.todos.slice(0, 50).map((x, i) => {
        const t = (x ?? {}) as Record<string, unknown>
        const status = t.status === 'in_progress' || t.status === 'completed' ? t.status : 'pending'
        return { id: String(t.id ?? i + 1), text: String(t.text ?? ''), status } as LiveTodo
      }).filter((t) => t.text)
    : undefined
  const live: LeadLive = { steps, text: String(r.text ?? '').slice(0, 8000), done: r.done !== false, turn: r.turn == null ? undefined : String(r.turn) }
  if (todos) live.todos = todos
  if (r.stream === true) live.stream = true
  return live
}

export const liveSteps = (steps: LeadLive['steps']): LeadLive['steps'] => steps.filter((st, i) => st.text !== steps[i - 1]?.text).slice(-3)
