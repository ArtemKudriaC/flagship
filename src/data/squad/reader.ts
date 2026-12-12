import fs from 'node:fs'
import path from 'node:path'
import { SourceError } from '../source'
import { buildSnapshot, legacyRaw, type Input, type Raw, type RawEvent, type Refs } from './map'
import type { AppState } from './appstate'
import { isUnreachable } from './remote'
import type { Squad } from './runner'
import type { Lead, Snapshot } from '../../shared/contract'

const TAIL_BYTES = 512 * 1024
const CARD_TAIL_BYTES = 64 * 1024
const POOL = 4
const TELL_FILE = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)-\d+\.md$/
const TELL_KEEP = 30
const HISTORY_BATCH = 24

interface Tail {
  offset: number
  events: RawEvent[]
}

export function readTail(file: string, tail: Tail | undefined, limit: number): Tail {
  let t = tail ?? { offset: 0, events: [] }
  let size = 0
  try {
    size = fs.statSync(file).size
  } catch {
    return { offset: 0, events: [] }
  }
  if (size < t.offset) t = { offset: 0, events: [] }
  if (size === t.offset) return t
  const first = t.offset === 0
  const from = first ? Math.max(0, size - limit) : t.offset
  const buf = Buffer.alloc(size - from)
  const fd = fs.openSync(file, 'r')
  try {
    fs.readSync(fd, buf, 0, buf.length, from)
  } finally {
    fs.closeSync(fd)
  }
  const end = buf.lastIndexOf(10)
  if (end < 0) return t
  const lines = buf.subarray(0, end).toString('utf8').split('\n')
  if (first && from > 0) lines.shift()
  const events = [...t.events]
  for (const line of lines) {
    if (!line.trim()) continue
    try {
      events.push(JSON.parse(line) as RawEvent)
    } catch {
      continue
    }
  }
  return { offset: from + end + 1, events }
}

async function pool<T>(items: T[], fn: (x: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async () => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(POOL, items.length) }, worker))
}

const json = async (squad: Squad, args: string[]): Promise<any> => JSON.parse(await squad(args))

const ignored = (rel: string): boolean =>
  /\.lock$|(^|\/)\.[^/]*\.tmp$|\.taken-|inbox\/\.read|(^|\/)state\.json$|^[^/]+\/requests\/|lead\.stopping|lead\.asleep|listen\.pid|watch\.pid/.test(rel)

export class Reader {
  private raw: Raw = { leads: [], projects: [], asks: [] }
  private legacy = false
  private queue: Raw[] = []
  private archived: { id: string; at: string; free: boolean }[] = []
  private cardLists = new Map<string, Raw[]>()
  private reviews = new Map<string, Raw>()
  private cardEvents = new Map<string, Tail>()
  private threadEvents = new Map<string, Tail>()
  private tells = new Map<string, { id: string; ts: string; text: string }[]>()
  private channels = new Map<string, { responder: string | null; members: string[] }>()
  private models = new Map<string, Raw>()
  private configs = new Map<string, Raw>()
  private chiefTail: Tail = { offset: 0, events: [] }
  private drafts = new Map<string, Raw>()
  private queueAt = 0
  private remote = false
  private behind = false
  private chiefLast = 0
  private marks = new Map<string, string>()
  private seen = ''
  private leadStates = new Map<string, Lead['state']>()
  private leadChats = new Map<string, string | null>()
  refs: Refs = { cards: new Map(), threads: new Map(), leadThreads: new Map() }

  constructor(private squad: Squad, private root: string, private app: AppState) {}

  setRemote(on: boolean): void {
    if (this.remote === on) return
    this.remote = on
    this.seen = ''
    this.leadStates.clear()
    this.leadChats.clear()
    this.tells.clear()
    this.models.clear()
    this.cardEvents.clear()
    this.threadEvents.clear()
    this.chiefTail = { offset: 0, events: [] }
    this.drafts.clear()
    this.archived = []
    this.behind = false
    this.chiefLast = 0
    this.marks.clear()
  }

  get isLegacy(): boolean {
    return this.legacy
  }

  private dir = (...p: string[]): string => path.join(this.root, '.claude', 'squad', ...p)

  private async readSnapshot(): Promise<void> {
    try {
      this.raw = await json(this.squad, ['snapshot', '--json'])
      this.legacy = false
    } catch (e) {
      if (!(e instanceof SourceError) || e.error.code !== 'missing-squad-command') throw e
      const [status, needs] = await Promise.all([json(this.squad, ['status', '--json']), json(this.squad, ['needs-you', '--json'])])
      this.raw = legacyRaw(status, needs)
      this.legacy = true
    }
  }

  private projects(): string[] {
    return ((this.raw.leads ?? []) as Raw[]).map((l) => String(l.project))
  }

  private rowOf(p: string): Raw {
    return ((this.raw.projects ?? []) as Raw[]).find((r) => r.project === p) ?? {}
  }

  private async loadProject(p: string, free: boolean): Promise<void> {
    if (!this.legacy) {
      await this.squad(['card', 'list', p, '--all', '--json']).then((o) => this.cardLists.set(p, JSON.parse(o).cards ?? []), () => undefined)
      if (!free) await this.squad(['show', p, '--json']).then((o) => this.configs.set(p, JSON.parse(o)), () => undefined)
      if (!free && !this.leadChats.has(p) && process.env.FLAGSHIP_READONLY !== '1') {
        this.leadChats.set(p, null)
        await this.squad(['lead-chat', p, '--json']).then((o) => this.leadChats.set(p, String(JSON.parse(o).thread ?? '') || null), () => undefined)
      }
      else await this.squad(['channel', p, '--json']).then((o) => this.channels.set(p, JSON.parse(o)), () => undefined)
    }
    if (this.remote) return
    this.readModel(p)
    this.readTells(p)
    this.loadTails(p)
  }

  private readModel(p: string): void {
    try {
      this.models.set(p, JSON.parse(fs.readFileSync(this.dir(p, 'model.json'), 'utf8')))
    } catch {
      this.models.delete(p)
    }
  }

  private readTells(p: string): void {
    let names: string[] = []
    try {
      names = fs.readdirSync(this.dir(p, 'inbox')).filter((n) => TELL_FILE.test(n)).sort().slice(-TELL_KEEP)
    } catch {
      this.tells.delete(p)
      return
    }
    this.tells.set(
      p,
      names.flatMap((n) => {
        const m = n.match(TELL_FILE)
        if (!m) return []
        const ts = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])).toISOString()
        try {
          return [{ id: n, ts, text: fs.readFileSync(this.dir(p, 'inbox', n), 'utf8').trim() }]
        } catch {
          return []
        }
      }),
    )
  }

  private loadTails(p: string): void {
    const row = this.rowOf(p)
    const threads: Raw[] = row.threads ?? row.status?.threads ?? []
    for (const t of threads) {
      const id = String(t.id ?? t.thread)
      if (t.card) {
        const k = `${p}/${id}`
        this.cardEvents.set(k, readTail(this.dir(p, 'cards', `${id}.events.jsonl`), this.cardEvents.get(k), CARD_TAIL_BYTES))
      } else this.tailThread(p, id)
    }
    for (const w of (row.status?.workers ?? []) as Raw[]) {
      const k = `${p}/${w.key}`
      if (!this.cardEvents.has(k)) this.cardEvents.set(k, readTail(this.dir(p, 'cards', `${w.key}.events.jsonl`), undefined, CARD_TAIL_BYTES))
    }
  }

  private tailThread(p: string, id: string): void {
    const k = `${p}/${id}`
    this.threadEvents.set(k, readTail(this.dir(p, 'threads', `${id}.events.jsonl`), this.threadEvents.get(k), TAIL_BYTES))
  }

  private async loadReview(p: string, key: string): Promise<void> {
    await this.squad(['show', p, key, '--json']).then((o) => this.reviews.set(`${p}/${key}`, JSON.parse(o)), () => undefined)
  }

  private async loadReviews(only?: string[]): Promise<void> {
    if (this.legacy) return
    const todo: [string, string][] = []
    for (const r of (this.raw.projects ?? []) as Raw[]) {
      for (const w of (r.status?.workers ?? []) as Raw[]) {
        if (w.status === 'waits_owner' && w.mr_url && (!only || only.includes(`${r.project}/${w.key}`))) todo.push([String(r.project), String(w.key)])
      }
    }
    await pool(todo, ([p, k]) => this.loadReview(p, k))
  }

  private readArchived(): void {
    let names: string[] = []
    try {
      names = fs.readdirSync(this.dir('.archive'))
    } catch {
      names = []
    }
    this.archived = names.flatMap((n) => {
      const m = n.match(/^(.+)-(\d{4}-\d\d-\d\d)$/)
      if (!m) return []
      let free = false
      try {
        free = /^channel:\s*free\s*$/m.test(fs.readFileSync(this.dir('.archive', n, 'SQUAD.md'), 'utf8'))
      } catch {
        free = false
      }
      return [{ id: m[1], at: m[2], free }]
    })
  }

  private readChief(): void {
    this.chiefTail = readTail(this.dir('chief', 'conversation.jsonl'), this.chiefTail, TAIL_BYTES)
    this.drafts.clear()
    try {
      for (const n of fs.readdirSync(this.dir('chief', 'drafts'))) {
        if (!n.endsWith('.json')) continue
        try {
          const d = JSON.parse(fs.readFileSync(this.dir('chief', 'drafts', n), 'utf8'))
          this.drafts.set(String(d.id), d)
        } catch {
          continue
        }
      }
    } catch {
      return
    }
  }

  async full(): Promise<void> {
    await this.readSnapshot()
    await this.loadAll()
  }

  private async loadAll(): Promise<void> {
    this.seen = JSON.stringify(this.raw)
    const rawLeads: Raw[] = this.raw.leads ?? []
    await pool(rawLeads, (l) => this.loadProject(String(l.project), l.channel === 'free'))
    await this.loadReviews()
    if (this.remote) return this.remoteHistory()
    this.readArchived()
    this.readChief()
  }

  private async remoteHistory(): Promise<void> {
    this.behind = false
    try {
      const c = await json(this.squad, ['chief', 'history', '--since', String(this.chiefLast), '--json'])
      this.chiefTail.events.push(...((c.turns ?? []) as RawEvent[]))
      this.chiefLast = Number(c.last) || 0
      this.drafts = new Map(((c.drafts ?? []) as Raw[]).map((d) => [String(d.id), d]))
    } catch (e) {
      if (isUnreachable(e)) throw e
      return
    }
    const stale: { p: string; id: string; card: boolean; mark: string; updated: string }[] = []
    for (const p of this.projects()) {
      const row = this.rowOf(p)
      for (const t of (row.threads ?? row.status?.threads ?? []) as Raw[]) {
        const id = String(t.id ?? t.thread)
        const mark = JSON.stringify([t.last, t.events, t.updated])
        if (this.marks.get(`${p}/${id}`) !== mark) stale.push({ p, id, card: Boolean(t.card), mark, updated: String(t.updated ?? '') })
      }
    }
    stale.sort((a, b) => Number(a.card) - Number(b.card) || b.updated.localeCompare(a.updated))
    this.behind = stale.length > HISTORY_BATCH
    await pool(this.projects(), (p) => this.remoteTells(p))
    await pool(stale.slice(0, HISTORY_BATCH), (t) => this.remoteThread(t.p, t.id, t.card, t.mark))
  }

  private async remoteTells(p: string): Promise<void> {
    try {
      const list = (await json(this.squad, ['inbox', p, '--json'])) as Raw[]
      this.tells.set(p, list.slice(-TELL_KEEP).map((t) => ({ id: String(t.file), ts: String(t.ts ?? ''), text: String(t.text ?? '') })))
    } catch (e) {
      if (isUnreachable(e)) throw e
    }
  }

  private async remoteThread(p: string, id: string, card: boolean, mark: string): Promise<void> {
    const k = `${p}/${id}`
    const into = card ? this.cardEvents : this.threadEvents
    const had = into.get(k) ?? { offset: 0, events: [] }
    try {
      const h = await json(this.squad, ['history', p, id, '--since', String(had.offset), '--json'])
      into.set(k, { offset: Number(h.last) || 0, events: [...had.events, ...((h.events ?? []) as RawEvent[])] })
    } catch (e) {
      if (isUnreachable(e)) throw e
    }
    this.marks.set(k, mark)
  }

  async poll(every: boolean): Promise<void> {
    await this.readSnapshot()
    if (every || JSON.stringify(this.raw) !== this.seen) await this.loadAll()
    else if (this.remote && this.behind) await this.remoteHistory()
    await this.refreshQueue()
  }

  async refreshQueue(force = false): Promise<void> {
    if (!force && Date.now() - this.queueAt < 15000) return
    this.queueAt = Date.now()
    try {
      this.queue = (await json(this.squad, ['queue', '--json'])).items ?? []
    } catch (e) {
      if (isUnreachable(e)) throw e
      this.queue = []
    }
  }

  async onFiles(paths: string[]): Promise<{ queue: boolean }> {
    let snapshot = false
    let queue = false
    let asks = false
    const cards = new Set<string>()
    const reviews = new Set<string>()
    const reload = new Set<string>()
    for (const rel of paths.map((x) => x.split(path.sep).join('/')).filter((x) => !ignored(x))) {
      const parts = rel.split('/')
      const [p, kind, name] = parts
      if (rel === 'needs-you.jsonl') asks = queue = true
      else if (rel === 'decisions.jsonl') queue = true
      else if (p === 'chief') this.readChief()
      else if (p === '.archive') this.readArchived()
      else if (kind === 'threads' && name?.endsWith('.events.jsonl')) {
        this.tailThread(p, name.replace(/\.events\.jsonl$/, ''))
        snapshot = true
      } else if (kind === 'cards' && name?.endsWith('.events.jsonl')) {
        const k = `${p}/${name.replace(/\.events\.jsonl$/, '')}`
        this.cardEvents.set(k, readTail(this.dir(p, 'cards', name), this.cardEvents.get(k), CARD_TAIL_BYTES))
      } else if (kind === 'cards') {
        cards.add(p)
        snapshot = queue = true
      } else if (kind === 'reviews' && name?.endsWith('.json')) reviews.add(`${p}/${name.replace(/\.json$/, '')}`)
      else if (kind === 'inbox') {
        this.readTells(p)
        snapshot = true
      } else if (kind === 'model.json') {
        this.readModel(p)
        snapshot = true
      } else if (kind === 'now.json') snapshot = true
      else if (kind === 'SQUAD.md' || kind === 'squad.yaml') reload.add(p)
      else if (kind === 'queue.json' || kind === 'workers' || kind === 'reads.json' || kind === 'board.json' || kind === 'lead.id') snapshot = true
    }
    if (snapshot || cards.size || reload.size) await this.readSnapshot()
    if (asks && !snapshot) await this.readAsks()
    for (const p of cards) {
      await this.squad(['card', 'list', p, '--all', '--json']).then((o) => this.cardLists.set(p, JSON.parse(o).cards ?? []), () => undefined)
    }
    for (const p of reload) await this.loadProject(p, ((this.raw.leads ?? []) as Raw[]).some((l) => l.project === p && l.channel === 'free'))
    for (const p of this.projects()) this.loadTails(p)
    if (reviews.size) await this.loadReviews([...reviews])
    return { queue }
  }

  private async readAsks(): Promise<void> {
    try {
      this.raw = { ...this.raw, asks: await json(this.squad, ['needs-you', '--json']) }
    } catch {
      return
    }
  }

  build(): Snapshot {
    const events = new Map<string, RawEvent[]>()
    for (const [k, t] of this.threadEvents) events.set(k, t.events)
    const cardEvents = new Map<string, RawEvent[]>()
    for (const [k, t] of this.cardEvents) cardEvents.set(k, t.events)
    const input: Input = {
      snapshot: this.raw,
      legacy: this.legacy,
      queue: this.queue,
      archivedProjects: this.archived,
      cardLists: this.cardLists,
      reviews: this.reviews,
      cardEvents,
      threadEvents: events,
      tellLines: this.tells,
      leadChats: this.leadChats,
      channels: this.channels,
      models: this.models,
      configs: this.configs,
      turns: this.chiefTail.events,
      drafts: this.drafts,
      app: this.app.value,
      now: Date.now(),
      remote: this.remote,
      leadStates: this.leadStates,
    }
    const { snap, refs } = buildSnapshot(input, this.root)
    this.refs = refs
    this.leadStates = new Map(Object.values(snap.leads).map((l) => [l.project, l.state]))
    if (refs.marksChanged) this.app.update(() => {})
    return snap
  }
}
