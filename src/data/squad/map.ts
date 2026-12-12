import {
  emptySnapshot,
  type Ask,
  type Blocker,
  type Card,
  type CardState,
  type ChiefConversation,
  type ChiefMessage,
  type Effort,
  type Lead,
  type LeadIcon,
  type Project,
  type ReviewData,
  type Risk,
  type Snapshot,
  type Thread,
} from '../../shared/contract'
import { leadAuthor, secretReference, type AskX, type AttachmentX, type MessageX } from '../../shared/contract-inbox'
import { MODELS, type TaskSource } from '../../shared/contract-projects'

export type Raw = Record<string, any>

export interface RawEvent extends Raw {
  n: number
  ts: string
  actor: string
  type: string
  text?: string
}

export interface Input {
  snapshot: Raw
  legacy: boolean
  queue: Raw[]
  archivedProjects: { id: string; at: string; free: boolean }[]
  cardLists: Map<string, Raw[]>
  reviews: Map<string, Raw>
  cardEvents: Map<string, RawEvent[]>
  threadEvents: Map<string, RawEvent[]>
  tellLines: Map<string, { id: string; ts: string; text: string }[]>
  leadChats?: Map<string, string | null>
  channels: Map<string, { responder: string | null; members: string[] }>
  models: Map<string, Raw>
  configs: Map<string, Raw>
  turns: Raw[]
  drafts: Map<string, Raw>
  app: { discardedDrafts: string[]; editedDrafts: string[]; chiefStarts: { id: string; ts: string }[]; proposals: Record<string, string>; settings: Record<string, unknown>; marks?: Record<string, number>; dismissedAsks?: string[]; deletedThreads?: string[]; hiddenAt?: Record<string, string> }
  now: number
  remote?: boolean
  leadStates?: Map<string, Lead['state']>
}

export interface Refs {
  cards: Map<string, { project: string; key: string }>
  threads: Map<string, { project: string; thread: string | null; all: string[]; kind: Thread['kind'] }>
  leadThreads: Map<string, string | null>
  marksChanged?: boolean
}

export const COLORS = ['#1084fe', '#ff6700', '#00bca6', '#9159fe', '#e5484d', '#f5a524']
export const SHAPES = ['circle', 'blob', 'squircle', 'square'] as const

const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
const RISKS: Risk[] = ['low', 'medium', 'high']

export const modelLabel = (alias: unknown): string => {
  if (typeof alias !== 'string' || !alias) return MODELS[0]
  return MODELS.find((m) => m.toLowerCase().startsWith(alias.toLowerCase())) ?? alias
}

export const modelAlias = (label: string): string => {
  const family = label.toLowerCase().match(/opus|sonnet|haiku/)
  return family ? family[0] : label.trim()
}

export function age(ts: unknown, now: number): string | undefined {
  const t = typeof ts === 'string' ? Date.parse(ts) : NaN
  if (Number.isNaN(t)) return undefined
  const m = Math.max(0, Math.round((now - t) / 60000))
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.round(m / 60)}h`
  return `${Math.round(m / 1440)}d`
}

const bytes = (n: number): string => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`)

const split = (v: unknown): string[] =>
  typeof v === 'string' ? v.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean) : []

export const threadKey = (project: string, thread: string): string => `${project}~${thread}`

const workerState = (w: Raw | undefined, held: Raw | undefined, after: boolean): { state: CardState; blocker: Blocker } => {
  const status = String(w?.status ?? 'queued')
  let blocker: Blocker = held?.blocker?.kind === 'limit' ? 'limit' : after ? 'after' : 'ready'
  if (/touches|same files|overlap/i.test(String(w?.reason ?? ''))) blocker = 'files'
  switch (status) {
    case 'running':
    case 'stopping':
      return { state: /check|ci\b|test/i.test(String(w?.step ?? '')) ? 'checks' : 'running', blocker }
    case 'waits_owner':
      return { state: w?.mr_url ? 'review' : 'waiting', blocker }
    case 'needs_owner':
      return { state: 'waiting', blocker }
    case 'waiting':
      return { state: 'waiting', blocker: after ? 'after' : blocker }
    case 'done':
    case 'verified':
      return { state: 'done', blocker }
    case 'failed':
    case 'unmet':
    case 'stalled':
    case 'interrupted':
    case 'orphaned':
      return { state: 'failed', blocker }
    case 'stopped':
      return { state: /^rejected by the owner/i.test(String(w?.reason ?? '')) ? 'archived' : 'held', blocker }
    case 'cancelled':
      return { state: 'archived', blocker }
    default:
      return { state: 'queued', blocker }
  }
}

const LEAD_NULLS = ['pid', 'status', 'alive', 'login', 'since']

export function leadUnknown(l: Raw, row: Raw | undefined): boolean {
  if (l.alive !== null || l.since != null || l.session === null) return false
  const lead = row?.status?.lead
  return !lead || LEAD_NULLS.every((k) => lead[k] == null)
}

function leadOf(l: Raw, id: string, st: { asks: number; cap: number; unknown?: Lead['state'] | 'none' }, cfg: Raw | undefined, model: Raw | undefined): Lead {
  const alive = l.alive === true
  const working = Boolean(l.now?.text) || (l.workers_running ?? 0) > 0
  const known: Lead['state'] = alive ? (st.asks ? 'waiting' : working ? 'working' : 'idle') : l.asleep ? 'asleep' : 'stopped'
  const state: Lead['state'] = st.unknown ? (st.unknown === 'none' || st.unknown === 'stopped' ? 'asleep' : st.unknown) : known
  const ICONS: Record<Lead['state'], { icon: LeadIcon; text: string }> = {
    working: { icon: 'working', text: 'Working' },
    waiting: { icon: 'question', text: `${st.asks} waiting for you` },
    blocked: { icon: 'failed', text: 'Blocked' },
    idle: { icon: 'idle', text: 'Idle' },
    asleep: { icon: 'asleep', text: 'Asleep' },
    stopped: { icon: 'stopped', text: 'Stopped' },
  }
  const effort = EFFORTS.includes(l.effort) ? (l.effort as Effort) : 'medium'
  const sources: Raw[] = cfg?.sources ?? []
  const taskSources: TaskSource[] = sources
    .filter((s) => ['jira', 'gitlab', 'github'].includes(String(s.kind)))
    .map((s) => ({ id: s.kind, detail: String(s.name ?? s.kind), on: true }))
  const label: Record<string, string> = { jira: 'Jira', github: 'GitHub', gitlab: 'GitLab' }
  const lead: Lead = {
    project: id,
    model: modelLabel(l.model),
    effort,
    state,
    status: ICONS[state],
    now: String(l.now?.text ?? ''),
    workers: { running: l.workers_running ?? 0, max: model?.workers ?? st.cap },
    sources: [...new Set(taskSources.map((t) => label[t.id]))],
    taskSources,
  }
  if (l.now?.text && l.now?.at) lead.nowAt = String(l.now.at)
  if (l.name) lead.name = String(l.name)
  if (l.since) lead.since = String(l.since)
  if (cfg?.review?.maxRounds) lead.rounds = Number(cfg.review.maxRounds)
  return lead
}

export function mapAttachment(a: Raw, root: string): AttachmentX {
  const name = String(a.name ?? a.path ?? 'file')
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const kind = /^(png|jpe?g|gif|webp|heic)$/.test(ext) ? 'image' : ext === 'pdf' ? 'pdf' : 'table'
  const rel = String(a.path ?? '')
  return { id: name, name, kind, size: bytes(Number(a.bytes ?? 0)), path: rel.startsWith('/') ? rel : `${root}/${rel}` }
}

const humanAuthor = (actor: string, project: string): string => {
  if (actor === 'owner' || /^desktop(-|$)/.test(actor)) return 'owner'
  const named = actor.match(/^(?:lead|coordinator)-(.+)$/)
  return leadAuthor(named ? named[1] : project)
}

export function mapMessages(events: RawEvent[], project: string, root: string, keys: string[]): MessageX[] {
  const out: MessageX[] = []
  for (const e of events) {
    if (e.type !== 'message') continue
    const text = String(e.text ?? '').replace(/\bNeeds? you\s+Needs you:/i, 'Needs you:')
    out.push({
      id: `${e.thread ?? ''}:${e.n}`,
      n: e.n,
      ts: e.ts,
      author: humanAuthor(e.actor, project),
      text,
      attachments: (e.attachments ?? []).map((a: Raw) => mapAttachment(a, root)),
      cards: keys.filter((k) => new RegExp(`(^|[^A-Za-z0-9-])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9-])`).test(text)),
    })
  }
  return out
}

const SECRET_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/

function mapQueueItem(it: Raw): AskX {
  const kind: Ask['kind'] = it.kind === 'question' ? 'question' : ['stuck', 'stopped'].includes(it.kind) ? 'stuck' : 'approve'
  const actions: Ask['actions'] = (it.actions ?? []).flatMap((a: string) =>
    a === 'restart' ? ['approve'] : a === 'cancel' ? ['reject'] : ['approve', 'reject', 'rework', 'defer'].includes(a) ? [a] : [],
  )
  const ask: AskX = {
    id: String(it.id),
    project: String(it.project),
    kind,
    title: String(it.title ?? ''),
    detail: String(it.detail ?? ''),
    options: [],
    risk: RISKS.includes(it.risk) ? it.risk : 'low',
    createdAt: String(it.created_at ?? ''),
    status: 'open',
    actions,
  }
  const orphan = String(it.id).match(/^[^:]+:(?:orphan|after|stopped)-(.+)$/)
  if (orphan) ask.card = orphan[1]
  const url = it.mr?.url ?? it.source?.url
  if (url) ask.view = { pr: { label: it.mr?.number ? `#${it.mr.number}` : String(it.title ?? ''), url: String(url) } }
  return ask
}

const NO_HISTORY_MIN = 10
const QUEUE_WAIT = /^waiting \S+: /
const isQueueLine = (a: { title: string; detail?: string }): boolean => QUEUE_WAIT.test(a.title) && `${a.title} ${a.detail ?? ''}`.includes('(queued)')
const newerThan = (ts: unknown, at: string | undefined): boolean => !!at && typeof ts === 'string' && ts > at

function mapFeedAsk(a: Raw): AskX {
  const id = String(a.id)
  const question = String(a.question ?? '')
  const secret = a.kind !== 'permission' && /key|token|secret|password/i.test(question) ? question.match(SECRET_NAME)?.[0] : undefined
  const ask: AskX = {
    id,
    project: String(a.project),
    kind: secret ? 'secret' : id.startsWith('queue:') ? 'stuck' : 'question',
    title: question,
    detail: String(a.link ?? ''),
    options: (a.options ?? []).map(String),
    risk: 'low',
    createdAt: String(a.ts ?? ''),
    status: 'open',
    actions: [],
  }
  if (a.card) ask.card = String(a.card)
  if (a.default) ask.default = String(a.default)
  if (secret) ask.view = { secret: { project: ask.project, name: secret }, reference: secretReference(ask.project, secret) }
  return ask
}

function mapReview(r: Raw, queueItem: Raw | undefined): ReviewData {
  const desc = String(r.description ?? '')
  const images: string[] = r.images ?? []
  const alt = (name: string) => desc.match(new RegExp(`!\\[${name}\\]\\(([^)\\s]+)\\)`, 'i'))?.[1]
  const comments: Raw[] = r.comments ?? []
  const ci = queueItem?.ci?.status
  return {
    reviewer: String(comments[0]?.author ?? 'reviewer'),
    round: Number(r.rounds ?? 0),
    maxRounds: Number(r.max_rounds ?? 0),
    mr: {
      id: String(r.mr ?? '').split('/').pop() ?? '',
      url: String(r.mr ?? ''),
      ci: ci === 'success' ? 'passed' : ci === 'failed' || ci === 'failure' ? 'failed' : 'running',
      description: desc,
      before: alt('before') ?? images[0],
      after: alt('after') ?? images[1],
    },
    comments: comments.map((c) => ({
      id: String(c.id),
      author: String(c.author ?? ''),
      text: String(c.body ?? ''),
      ...(c.path ? { file: `${c.path}${c.line ? `:${c.line}` : ''}` } : {}),
      resolved: Boolean(c.resolved),
      ...(c.at ? { at: String(c.at) } : {}),
    })),
  }
}

const WHO: [RegExp, string][] = [[/^owner$/, 'You'], [/^lead-/, 'Lead'], [/^worker-/, 'Worker'], [/^ci$/, 'CI']]

function activityOf(events: RawEvent[]): Card['activity'] {
  return events
    .filter((e) => e.type !== 'reaction' && (e.text || e.type === 'message'))
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts)) || a.n - b.n)
    .slice(-20)
    .map((e) => ({ ts: e.ts, who: WHO.find(([re]) => re.test(e.actor))?.[1] ?? e.actor, text: String(e.text ?? e.type) }))
}

const markOf = (index: number): { color: string; shape: (typeof SHAPES)[number] } => ({ color: COLORS[index % COLORS.length], shape: SHAPES[index % SHAPES.length] })

function assignMarks(marks: Record<string, number>, ids: string[]): boolean {
  let changed = false
  for (const id of ids) {
    if (id in marks) continue
    marks[id] = Math.max(-1, ...Object.values(marks)) + 1
    changed = true
  }
  return changed
}

export function buildSnapshot(input: Input, root: string): { snap: Snapshot; refs: Refs } {
  const s = emptySnapshot()
  const refs: Refs = { cards: new Map(), threads: new Map(), leadThreads: new Map() }
  const raw = input.snapshot
  const rawLeads: Raw[] = raw.leads ?? []
  const cap = raw.machine?.max ?? 0
  s.machines.mac = { id: 'mac', name: 'Mac', kind: 'mac', detail: 'this Mac', online: true, current: true }
  s.settings.thisMac = { name: 'This Mac', workers: cap, version: input.legacy ? 'older squad: cards and threads need squad snapshot' : '' }

  const feed: AskX[] = (raw.asks ?? []).flatMap((g: Raw) => (g.items ?? []).map(mapFeedAsk))
  const queued: AskX[] = input.queue.map(mapQueueItem)
  const dismissed = new Set(input.app.dismissedAsks ?? [])
  const hiddenAt = input.app.hiddenAt ?? {}
  for (const a of [...queued, ...feed]) {
    if (dismissed.has(a.id) && !newerThan(a.createdAt, hiddenAt[`ask:${a.id}`])) continue
    if (a.kind === 'stuck' && a.card && isQueueLine(a)) continue
    s.asks[a.id] = a
  }
  const openByProject = new Map<string, number>()
  for (const a of Object.values(s.asks)) openByProject.set(a.project, (openByProject.get(a.project) ?? 0) + 1)
  const askByCard = new Map<string, string>()
  for (const a of feed) if (a.card) askByCard.set(`${a.project}/${a.card}`, a.id)

  const projectRows: Raw[] = raw.projects ?? []
  const rowOf = new Map(projectRows.map((p) => [String(p.project), p]))
  const projectLeads = rawLeads.filter((l) => l.channel !== 'free').sort((a, b) => String(a.project).localeCompare(String(b.project)))
  const marks = input.app.marks ?? {}
  refs.marksChanged = assignMarks(marks, [...projectLeads.map((l) => String(l.project)), ...input.archivedProjects.filter((a) => !a.free).map((a) => a.id)])
  projectLeads.forEach((l, i) => {
    const id = String(l.project)
    const project: Project = {
      id, name: String(l.name ?? id), path: '', archived: false, machine: 'mac', order: i,
      mark: markOf(marks[id]),
      plan: { perDay: 0, mainGreen: true },
    }
    s.projects[id] = project
    s.leads[id] = leadOf(
      l,
      id,
      { asks: openByProject.get(id) ?? 0, cap, unknown: input.remote && leadUnknown(l, rowOf.get(id)) ? input.leadStates?.get(id) ?? 'none' : undefined },
      input.configs.get(id),
      input.models.get(id),
    )
  })
  input.archivedProjects.forEach((a, i) => {
    if (s.projects[a.id]) return
    if (a.free) {
      s.threads[a.id] = { id: a.id, kind: 'group', title: a.id, members: [], archived: true, unread: 0, updatedAt: a.at }
      s.messages[a.id] = {}
      return
    }
    s.projects[a.id] = {
      id: a.id, name: a.id, path: '', archived: true, machine: 'mac', order: projectLeads.length + i,
      mark: markOf(marks[a.id]),
      plan: { perDay: 0, mainGreen: true },
      archivedAt: a.at,
    } as Project
  })

  const keyFor = new Map<string, string>()
  const taken = new Set<string>()
  const live = (id: string) => (id.includes('/') ? id.split('/').pop() ?? id : id)
  const blank = (w: Raw): boolean => !w.started && !w.session && !w.task_id
  const neverRanHere = (w: Raw): boolean => w.status === 'orphaned' && blank(w)
  const strangers = projectRows.reduce((n, p) => n + ((p.status?.workers ?? []) as Raw[]).filter(neverRanHere).length, 0)
  for (const id of Object.keys(s.projects)) {
    if (s.projects[id].archived) continue
    const row = rowOf.get(id) ?? {}
    const files: Raw[] = input.cardLists.get(id) ?? (row.cards ?? []).map((c: Raw) => ({ ...c, archived: false, body: '' }))
    for (const f of files) {
      const real = String(f.key)
      const app = taken.has(real) ? `${real}@${id}` : real
      taken.add(app)
      keyFor.set(`${id}/${real}`, app)
      refs.cards.set(app, { project: id, key: real })
    }
  }

  for (const id of Object.keys(s.projects)) {
    if (s.projects[id].archived) continue
    const row = rowOf.get(id) ?? {}
    const workers = new Map<string, Raw>(((row.status?.workers ?? []) as Raw[]).map((w) => [String(w.key), w]))
    const orphaned = strangers >= NO_HISTORY_MIN ? [...workers.values()].filter(neverRanHere) : []
    const noHistory = orphaned.length > 0
    if (noHistory) {
      s.projects[id].noHistory = true
      for (const w of orphaned) delete s.asks[`${id}:orphan-${w.key}`]
    }
    const queueRows: Raw[] = row.queue ?? []
    const heldBy = new Map(queueRows.map((q) => [String(q.key), q]))
    const files: Raw[] = input.cardLists.get(id) ?? (row.cards ?? []).map((c: Raw) => ({ ...c, archived: false, body: '' }))
    s.queue[id] = queueRows.map((q) => keyFor.get(`${id}/${q.key}`) ?? String(q.key))
    for (const f of files) {
      const real = String(f.key)
      const key = keyFor.get(`${id}/${real}`) ?? real
      const fields: Raw = f.fields ?? {}
      const w = workers.get(real)
      const deps = split(fields.after).map((d) => (d.includes('/') ? keyFor.get(d) : keyFor.get(`${id}/${d}`)) ?? live(d))
      const archived = Boolean(f.archived)
      const stateInfo = archived ? { state: 'archived' as CardState, blocker: 'ready' as Blocker } : workerState(w, heldBy.get(real), deps.length > 0 && !deps.every((d) => s.cards[d]?.state === 'done'))
      const events = input.cardEvents.get(`${id}/${real}`) ?? []
      const closing = [...events].sort((a, b) => b.n - a.n).find((e) => e.type === 'decision' || e.type === 'outcome')
      if (noHistory && w && neverRanHere(w) && stateInfo.state === 'failed') stateInfo.state = 'archived'
      if (noHistory && w && w.status === 'waiting' && blank(w) && !heldBy.has(real)) stateInfo.state = 'archived'
      if (stateInfo.state === 'failed' && closing?.type === 'decision' && /^merged\b/i.test(String(closing.text ?? ''))) stateInfo.state = 'done'
      const card: Card = {
        key,
        project: id,
        title: String(fields.title ?? w?.title ?? real),
        state: stateInfo.state,
        blocker: stateInfo.blocker,
        risk: RISKS.includes(w?.risk) ? (w?.risk as Risk) : 'low',
        effort: EFFORTS.includes(fields.effort) ? fields.effort : 'medium',
        deps,
        sharedFiles: split(fields.touches),
        body: String(f.body ?? ''),
        checks: [
          ...(fields.evidence ? [{ text: String(fields.evidence), state: 'met' as const }] : []),
          ...(fields.not_verified ? [{ text: String(fields.not_verified), state: 'open' as const }] : []),
        ],
        activity: activityOf(events),
      }
      if (fields.jira && /^https?:\/\//.test(String(fields.jira))) card.mr = String(fields.jira)
      else if (fields.jira) {
        card.jira = String(fields.jira)
        card.source = 'Jira'
      }
      if (w?.reason) card.note = String(w.reason)
      const when = age(w?.started ?? w?.queued_at, input.now)
      if (when) card.age = when
      if (w?.mr_url) card.mr = String(w.mr_url)
      if (w?.finished) card.doneAt = String(w.finished)
      const review = input.reviews.get(`${id}/${real}`)
      if (review && w?.mr_url) card.review = mapReview(review, input.queue.find((q) => q.mr?.url === w.mr_url))
      const ask = askByCard.get(`${id}/${real}`)
      if (ask) card.detail = { needsYou: true, held: { kind: 'question', id: ask } }
      if (card.state === 'archived' && ask) card.state = 'waiting'
      else if (card.state === 'archived' && w?.mr_url && input.queue.some((q) => q.mr?.url === w.mr_url)) card.state = 'held'
      s.cards[key] = card
    }
  }

  const weekAgo = input.now - 7 * 86400000
  for (const id of Object.keys(s.projects)) {
    const merged = Object.values(s.cards).filter((c) => c.project === id && c.state === 'done' && Date.parse(c.doneAt ?? '') >= weekAgo).length
    s.projects[id].plan.perDay = merged ? Math.max(1, Math.round(merged / 7)) : 0
  }

  const keysOf = (p: string) => Object.values(s.cards).filter((c) => c.project === p).map((c) => c.key)
  const addThread = (t: Thread, msgs: MessageX[]) => {
    s.threads[t.id] = t
    s.messages[t.id] = Object.fromEntries(msgs.map((m) => [m.id, m]))
  }

  for (const id of Object.keys(s.projects)) {
    if (s.projects[id].archived) continue
    const rows: Raw[] = ((rowOf.get(id)?.threads ?? rowOf.get(id)?.status?.threads ?? []) as Raw[]).filter((t) => !t.card).sort((a, b) => String(a.created).localeCompare(String(b.created)) || String(a.id ?? a.thread).localeCompare(String(b.id ?? b.thread)))
    const idOf = (t: Raw) => String(t.id ?? t.thread)
    const named = String(input.leadChats?.get(id) ?? rowOf.get(id)?.lead_thread ?? rowOf.get(id)?.status?.lead_thread ?? '')
    const lead = (named && rows.find((t) => idOf(t) === named)) || rows.find((t) => !t.resolved)
    refs.leadThreads.set(id, lead ? idOf(lead) : null)
    const leadEvents = input.threadEvents.get(`${id}/${lead ? idOf(lead) : ''}`) ?? []
    const posted = new Set(leadEvents.filter((e) => e.type === 'message' && humanAuthor(e.actor, id) === 'owner').map((e) => String(e.text ?? '').trim()))
    const told = new Set(leadEvents.map((e) => String(e.tell ?? '')).filter(Boolean))
    const tells = (input.tellLines.get(id) ?? []).filter((t) => !posted.has(t.text) && !told.has(t.id)).map((t): MessageX => ({ id: `tell:${t.id}`, n: 0, ts: t.ts, author: 'owner', text: t.text, attachments: [], cards: [] }))
    const leadMsgs = lead ? mapMessages(input.threadEvents.get(`${id}/${idOf(lead)}`) ?? [], id, root, keysOf(id)) : []
    const merged = [...leadMsgs, ...tells].sort((a, b) => a.ts.localeCompare(b.ts)).map((m, i) => ({ ...m, n: i + 1 }))
    const leadId = `lead-${id}`
    refs.threads.set(leadId, { project: id, thread: lead ? idOf(lead) : null, all: lead ? [idOf(lead)] : [], kind: 'lead' })
    addThread(
      { id: leadId, kind: 'lead', project: id, title: s.projects[id].name, members: [], archived: false, unread: Number(lead?.unread ?? 0), updatedAt: String(lead?.updated ?? merged[merged.length - 1]?.ts ?? '') },
      merged,
    )
    for (const t of rows) {
      if (t === lead) continue
      const tid = threadKey(id, idOf(t))
      refs.threads.set(tid, { project: id, thread: idOf(t), all: [idOf(t)], kind: 'topic' })
      addThread(
        { id: tid, kind: 'topic', project: id, title: String(t.title ?? idOf(t)), members: [], archived: Boolean(t.resolved), unread: Number(t.unread ?? 0), updatedAt: String(t.updated ?? '') },
        mapMessages(input.threadEvents.get(`${id}/${idOf(t)}`) ?? [], id, root, keysOf(id)),
      )
    }
  }

  for (const l of rawLeads.filter((x) => x.channel === 'free')) {
    const id = String(l.project)
    const row = rowOf.get(id) ?? {}
    const rows: Raw[] = ((row.threads ?? row.status?.threads ?? []) as Raw[]).filter((t) => !t.card)
    const info = input.channels.get(id)
    const events = rows.flatMap((t) => (input.threadEvents.get(`${id}/${String(t.id ?? t.thread)}`) ?? []).map((e) => ({ ...e, thread: String(t.id ?? t.thread) })))
    const msgs = mapMessages(events, id, root, []).sort((a, b) => a.ts.localeCompare(b.ts)).map((m, i) => ({ ...m, n: i + 1 }))
    const all = rows.map((t) => String(t.id ?? t.thread)).sort()
    refs.threads.set(id, { project: id, thread: all[all.length - 1] ?? null, all, kind: 'group' })
    const members = (info?.members ?? []).filter((m) => m !== 'owner').map((m) => m.replace(/^(lead|coordinator|worker)-/, ''))
    const group: Thread = {
      id, kind: 'group', title: String(l.name ?? id), members: [...new Set(members)], archived: false,
      unread: rows.reduce((n, t) => n + Number(t.unread ?? 0), 0),
      updatedAt: rows.map((t) => String(t.updated ?? '')).sort().pop() ?? '',
    }
    if (info?.responder) group.defaultResponder = info.responder
    addThread(group, msgs)
  }

  chiefInto(s, input)
  for (const id of input.app.deletedThreads ?? []) {
    if (newerThan(s.threads[id]?.updatedAt, hiddenAt[`thread:${id}`])) continue
    delete s.threads[id]
    delete s.messages[id]
  }
  return { snap: s, refs }
}

const clip = (text: string, max: number): string => {
  const one = text.replace(/\s+/g, ' ').trim()
  if (one.length <= max) return one
  const cut = one.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.:;]+$/, '')}…`
}

const hhmm = (ts: string): string => ts.slice(11, 16)

function chiefInto(s: Snapshot, input: Input): void {
  const starts = [{ id: 'chief', ts: '' }, ...input.app.chiefStarts]
  const turns = [...input.turns].sort((a, b) => String(a.ts).localeCompare(String(b.ts)))
  starts.forEach((start, i) => {
    const until = starts[i + 1]?.ts
    const mine = turns.filter((t) => String(t.ts) >= start.ts && (!until || String(t.ts) < until))
    if (!mine.length && i === 0 && starts.length > 1) return
    const messages: Record<string, ChiefMessage> = {}
    let n = 0
    for (const t of mine) {
      if (t.question) messages[`${t.id}-q`] = { id: `${t.id}-q`, n: ++n, ts: String(t.ts), author: 'owner', text: String(t.question), steps: [], actions: [] }
      messages[`${t.id}-a`] = { id: `${t.id}-a`, n: ++n, ts: String(t.ts), author: 'chief', text: String(t.answer ?? ''), steps: [], actions: [] }
      for (const did of (t.drafts ?? []) as string[]) {
        const d = input.drafts.get(did)
        if (!d || d.status === 'unknown') continue
        const base = { id: `${t.id}-${did}`, n: ++n, ts: String(d.sent_at ?? d.created_at ?? t.ts), author: 'chief' as const, steps: [], actions: [] }
        if (d.status === 'sent' || input.app.editedDrafts.includes(did)) messages[base.id] = { ...base, text: `Sent to 1 lead at ${hhmm(base.ts)}.`, muted: true }
        else if (input.app.discardedDrafts.includes(did)) messages[base.id] = { ...base, text: 'Draft discarded.', muted: true }
        else messages[base.id] = { ...base, text: `Send this to ${d.project}?`, draft: { id: did, to: [String(d.project)], text: String(d.text) } }
      }
    }
    const last = mine[mine.length - 1]
    const conv: ChiefConversation = {
      id: start.id,
      title: mine[0] ? clip(String(mine[0].question), 60) : 'New conversation',
      updatedAt: String(last?.ts ?? start.ts),
      messages,
    }
    s.chief[start.id] = conv
  })
}

export function legacyRaw(status: Raw, needs: Raw[]): Raw {
  return {
    version: 1,
    machine: status.machine,
    leads: status.leads ?? [],
    inbox: status.inbox ?? [],
    asks: needs,
    projects: (status.leads ?? []).filter((l: Raw) => l.channel !== 'free').map((l: Raw) => ({ project: l.project, cards: [], queue: [], threads: [] })),
  }
}
