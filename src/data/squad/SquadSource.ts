import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Command, Op, Snapshot } from '../../shared/contract'
import type { RestProposal } from '../../shared/contract-rest'
import { hideProjects } from '../hidden'
import { diff, setIn, writeOps } from '../snapshot'
import { fail, type DataArea, type LiveApi, type Source, type SquadHandler } from '../source'
import { AppState } from './appstate'
import { realHandlers, type Host, type RealCtx } from './commands'
import { projectFolder } from './folders'
import { Reader } from './reader'
import { makeSquad, nodeExec, type Exec, type Squad } from './runner'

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

export interface SquadOptions {
  bin?: string
  root?: string
  userData?: string
  host?: Host
  exec?: Exec
}

const NO_HOST: Host = { open: async () => fail('failed', 'No window to open the file in') }

export class SquadSource implements Source {
  private snap: Snapshot
  private emit: (ops: Op[]) => void = () => {}
  private handlers: Map<string, SquadHandler>
  private stops: (() => void)[] = []
  private live = new Map<string, { path: string[]; value: unknown }>()
  private watcher?: fs.FSWatcher
  private timer?: NodeJS.Timeout
  private changed = new Set<string>()
  private chain: Promise<void> = Promise.resolve()
  private root: string
  private squad: Squad
  private reader: Reader
  private app: AppState
  private userData: string
  private host: Host
  private exec: Exec

  constructor(private areas: DataArea[], opts: SquadOptions = {}) {
    this.root = opts.root ?? discoverRoot()
    this.exec = opts.exec ?? nodeExec
    this.squad = makeSquad(opts.bin ?? process.env.SQUAD_BIN ?? 'squad', this.root, this.exec)
    this.userData = opts.userData ?? process.env.FLAGSHIP_USER_DATA ?? ''
    this.app = new AppState(this.userData)
    this.reader = new Reader(this.squad, this.root, this.app)
    this.host = opts.host ?? NO_HOST
    this.handlers = realHandlers(areas)
    this.snap = this.reader.build()
  }

  async start(emit: (ops: Op[]) => void): Promise<Snapshot> {
    this.emit = emit
    await this.reader.full()
    this.snap = await this.compose()
    const api: LiveApi = {
      snapshot: () => this.snap,
      set: (p, value) => this.setLive(p, value),
    }
    for (const a of this.areas) if (a.live) this.stops.push(a.live(api))
    const dir = path.join(this.root, '.claude', 'squad')
    if (fs.existsSync(dir)) {
      this.watcher = fs.watch(dir, { recursive: true }, (_ev, name) => {
        if (name) this.changed.add(name)
        clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.schedule(() => this.onChanged()), 400)
      })
    }
    void this.schedule(async () => {
      await this.reader.refreshQueue(true)
      await this.publish()
    })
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

  private setLive(p: string[], value: unknown): void {
    const k = p.join('\u0000')
    if (value === undefined) this.live.delete(k)
    else this.live.set(k, { path: p, value })
    const ops: Op[] = []
    writeOps(this.snap as unknown as Record<string, unknown>, p, value, ops)
    if (ops.length) this.emit(ops)
  }

  private schedule(job: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(job, job).catch(() => undefined)
    return this.chain
  }

  private async onChanged(): Promise<void> {
    const names = [...this.changed]
    this.changed.clear()
    const { queue } = await this.reader.onFiles(names)
    if (queue) await this.reader.refreshQueue()
    await this.publish()
  }

  private async compose(): Promise<Snapshot> {
    const s = this.reader.build()
    for (const id of Object.keys(s.projects)) {
      if (s.projects[id].archived) continue
      const folder = projectFolder(this.root, id)
      if (folder.path) s.projects[id].path = folder.path
      if (folder.tests && s.leads[id]) s.leads[id].tests = folder.tests
    }
    const target = s as unknown as Record<string, unknown>
    const entries = await Promise.all(this.areas.flatMap((a) => a.reads ?? []).map((r) => r({ root: this.root, snap: s }).catch(() => [])))
    for (const list of entries) for (const e of list) setIn(target, e.path, e.value)
    const app = this.app.value
    for (const [k, v] of Object.entries(app.settings)) setIn(target, ['settings', k], v)
    for (const [id, decided] of Object.entries(app.proposals)) {
      const p = s.proposals[id] as RestProposal | undefined
      if (p) s.proposals[id] = { ...p, status: decided }
    }
    if (this.reader.isLegacy) s.settings.thisMac = { ...s.settings.thisMac, version: 'older squad: cards and threads need squad snapshot' }
    for (const e of this.live.values()) setIn(target, e.path, e.value)
    s.settings.hiddenProjects = [...app.hiddenProjects]
    return hideProjects(s)
  }

  private async publish(): Promise<void> {
    const next = await this.compose()
    const ops = diff(this.snap, next)
    this.snap = next
    if (ops.length) this.emit(ops)
  }

  async run(cmd: Command): Promise<void> {
    const h = this.handlers.get(cmd.name)
    if (!h) return fail('missing-squad-command', `squad has no command for ${cmd.name}`, cmd.name)
    const ctx: RealCtx = {
      snap: this.snap,
      squad: this.squad,
      refs: this.reader.refs,
      app: this.app,
      host: this.host,
      exec: this.exec,
      root: this.root,
      userData: this.userData,
      setFolder: (key, info) => this.setLive(['folders', key], info),
      setLive: (path, value) => this.setLive(path, value),
      requestId: () => `flagship-${randomUUID()}`,
      now: () => new Date().toISOString(),
    }
    try {
      await h(cmd.args, ctx)
    } finally {
      await this.schedule(async () => {
        await this.reader.full()
        if (/^(ask|mr|jira)\./.test(cmd.name)) await this.reader.refreshQueue(true)
        await this.publish()
      })
    }
  }
}
