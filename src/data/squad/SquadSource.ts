import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { emptySnapshot, type Ask, type Command, type Lead, type Op, type Project, type Snapshot } from '../../shared/contract'
import { diff, setIn, writeOps } from '../snapshot'
import { fail, SourceError, type DataArea, type LiveApi, type Source, type SquadCtx, type SquadHandler } from '../source'

const COLORS = ['#1084fe', '#ff6700', '#00bca6', '#9159fe', '#e5484d', '#f5a524']
const SHAPES = ['circle', 'blob', 'squircle', 'square'] as const

export function discoverRoot(): string {
  if (process.env.SQUAD_ROOT) return process.env.SQUAD_ROOT
  const starts = [process.cwd(), path.join(process.cwd(), '..', 'ai-core'), path.join(os.homedir(), 'IdeaProjects', 'ai-core')]
  for (const s of starts) {
    for (let d = s; d !== path.dirname(d); d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, '.claude', 'squad'))) return d
    }
  }
  return process.cwd()
}

export class SquadSource implements Source {
  private snap: Snapshot = emptySnapshot()
  private emit: (ops: Op[]) => void = () => {}
  private handlers = new Map<string, SquadHandler>()
  private areas: DataArea[]
  private stops: (() => void)[] = []
  private live = new Map<string, { path: string[]; value: unknown }>()
  private watcher?: fs.FSWatcher
  private timer?: NodeJS.Timeout
  private busy = false
  private root = discoverRoot()

  constructor(areas: DataArea[], private bin = process.env.SQUAD_BIN || 'squad') {
    this.areas = areas
    for (const a of areas) for (const [n, h] of Object.entries(a.squad)) this.handlers.set(n, h as SquadHandler)
  }

  private squad = (args: string[]): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile(this.bin, args, { cwd: this.root, env: { ...process.env, SQUAD_ROOT: this.root }, maxBuffer: 64e6, timeout: 30000 }, (err, out, errOut) => {
        if (err) reject(new SourceError({ code: 'failed', message: (errOut || err.message).trim().slice(0, 400) }))
        else resolve(out)
      })
    })

  async start(emit: (ops: Op[]) => void): Promise<Snapshot> {
    this.emit = emit
    this.snap = await this.read()
    const api: LiveApi = {
      snapshot: () => this.snap,
      set: (path, value) => {
        const k = path.join('\u0000')
        if (value === undefined) this.live.delete(k)
        else this.live.set(k, { path, value })
        const ops: Op[] = []
        writeOps(this.snap as unknown as Record<string, unknown>, path, value, ops)
        if (ops.length) this.emit(ops)
      },
    }
    for (const a of this.areas) if (a.live) this.stops.push(a.live(api))
    const dir = path.join(this.root, '.claude', 'squad')
    if (fs.existsSync(dir)) {
      this.watcher = fs.watch(dir, { recursive: true }, () => {
        clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.refresh(), 400)
      })
    }
    return this.snap
  }

  snapshot(): Snapshot {
    return this.snap
  }

  stop(): void {
    for (const f of this.stops) f()
    this.watcher?.close()
    clearTimeout(this.timer)
  }

  async run(cmd: Command): Promise<void> {
    const h = this.handlers.get(cmd.name)
    if (!h) return fail('missing-squad-command', `squad has no command for ${cmd.name}`, cmd.name)
    const ctx: SquadCtx = { snap: this.snap, squad: this.squad }
    await h(cmd.args, ctx)
    await this.refresh()
  }

  private async refresh(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const next = await this.read()
      const ops = diff(this.snap, next)
      this.snap = next
      if (ops.length) this.emit(ops)
    } catch {
      return
    } finally {
      this.busy = false
    }
  }

  private async read(): Promise<Snapshot> {
    const [status, queue] = await Promise.all([
      this.squad(['status', '--json']).then(JSON.parse),
      this.squad(['queue', '--json']).then(JSON.parse),
    ])
    const s = emptySnapshot()
    s.machines.mac = { id: 'mac', name: 'Mac', kind: 'mac', detail: 'this Mac', online: true, current: true }
    const leads: any[] = status.leads ?? []
    const waiting = new Map<string, number>()
    for (const it of queue.items ?? []) waiting.set(it.project, (waiting.get(it.project) ?? 0) + 1)
    leads.forEach((l, i) => {
      const id = String(l.project)
      const project: Project = {
        id, name: id, path: '', archived: false, machine: 'mac', order: i,
        mark: { color: COLORS[i % COLORS.length], shape: SHAPES[i % SHAPES.length] },
        plan: { perDay: 0, mainGreen: true },
      }
      const w = waiting.get(id) ?? 0
      const lead: Lead = {
        project: id, model: l.model ?? '', effort: (l.effort ?? 'medium') as Lead['effort'],
        state: l.alive ? (w ? 'waiting' : 'working') : l.asleep ? 'asleep' : 'stopped',
        status: w ? { icon: 'question', text: `${w} waiting for you` } : { icon: l.alive ? 'working' : 'stopped', text: l.alive ? 'Working' : 'Stopped' },
        now: '', workers: { running: l.workers_running ?? 0, max: status.machine?.max ?? 0 }, sources: [],
      }
      s.projects[id] = project
      s.leads[id] = lead
    })
    for (const it of queue.items ?? []) {
      const ask: Ask = {
        id: String(it.id), project: String(it.project), kind: it.kind === 'question' ? 'question' : it.kind === 'stuck' ? 'stuck' : 'approve',
        title: String(it.title ?? ''), detail: String(it.detail ?? ''), options: [], risk: it.risk ?? 'low',
        createdAt: String(it.created_at ?? ''), status: 'open', actions: it.actions ?? [],
      }
      s.asks[ask.id] = ask
    }
    const entries = await Promise.all(
      this.areas.flatMap((a) => a.reads ?? []).map((r) => r({ root: this.root, snap: s }).catch(() => [])),
    )
    for (const list of entries) for (const e of list) setIn(s as unknown as Record<string, unknown>, e.path, e.value)
    for (const e of this.live.values()) setIn(s as unknown as Record<string, unknown>, e.path, e.value)
    return s
  }
}
