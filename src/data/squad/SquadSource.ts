import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IDLE_LIVE, toLive, type Command, type LeadLive, type Op, type RemoteSettings, type Snapshot } from '../../shared/contract'
import type { RestProposal } from '../../shared/contract-rest'
import { hideProjects } from '../hidden'
import { diff, setIn, writeOps } from '../snapshot'
import { fail, SourceError, type DataArea, type LiveApi, type Source, type SquadHandler } from '../source'
import { AppState } from './appstate'
import { realHandlers, type Host, type RealCtx } from './commands'
import { projectFolder } from './folders'
import { Machines, ownerMachineFile } from './machine'
import { Reader } from './reader'
import { readPreview } from './attach'
import { LeadStreams } from './leadstream'
import { detectRemote, isUnreachable, REMOTE_OFF, unreachableText } from './remote'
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
  pollMs?: number
  detectMs?: number
  machineFile?: string
  claude?: string
  leadStream?: boolean
}

export const WAIT_TIMEOUT = 40 * 60 * 1000
const ADOPT = new Set(['working', 'waiting', 'blocked', 'idle'])

export const POLL_MS = 5000
export const DETECT_MS = 60000
const FULL_EVERY = 12
const PAIR_HINT = 'Not paired. Settings, Remote, Pair this Mac'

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
  private machines: Machines
  private userData: string
  private host: Host
  private exec: Exec
  private pollMs: number
  private detectMs: number
  private remote: RemoteSettings = REMOTE_OFF
  private offline = false
  private stopped = false
  private ticks = 0
  private poller?: NodeJS.Timeout
  private detector?: NodeJS.Timeout
  private streams: LeadStreams
  private streamOn: boolean

  constructor(private areas: DataArea[], opts: SquadOptions = {}) {
    this.root = opts.root ?? discoverRoot()
    this.exec = opts.exec ?? nodeExec
    this.pollMs = opts.pollMs ?? POLL_MS
    this.detectMs = opts.detectMs ?? DETECT_MS
    this.userData = opts.userData ?? process.env.FLAGSHIP_USER_DATA ?? ''
    this.app = new AppState(this.userData)
    this.machines = new Machines(this.app, this.userData, opts.machineFile ?? ownerMachineFile())
    this.machines.start()
    this.squad = makeSquad(opts.bin ?? process.env.SQUAD_BIN ?? 'squad', this.root, this.exec, process.env, () => this.remote.on, () => this.machines.path())
    this.reader = new Reader(this.squad, this.root, this.app)
    this.host = opts.host ?? NO_HOST
    this.handlers = realHandlers(areas)
    this.snap = this.reader.build()
    this.streamOn = opts.leadStream ?? (process.env.FLAGSHIP_SOURCE === 'squad' && process.env.FLAGSHIP_READONLY !== '1')
    this.streams = new LeadStreams({
      bin: opts.claude ?? process.env.SQUAD_CLAUDE ?? 'claude',
      root: this.root,
      onLive: (project, live) => this.setLive(['live', project], live),
    })
  }

  async start(emit: (ops: Op[]) => void): Promise<Snapshot> {
    this.emit = emit
    await this.detect()
    try {
      await this.reader.full()
      this.snap = await this.compose()
    } catch (e) {
      if (!this.remote.on || !isUnreachable(e)) throw e
      this.offline = true
      this.snap = await this.lastGood()
    }
    const api: LiveApi = {
      snapshot: () => this.snap,
      set: (p, value) => this.setLive(p, value),
    }
    for (const a of this.areas) if (a.live) this.stops.push(a.live(api))
    this.follow()
    this.detector = setInterval(() => void this.schedule(() => this.redetect()), this.detectMs)
    void this.schedule(() =>
      this.refresh(async () => {
        await this.reader.refreshQueue(true)
      }),
    )
    void this.adoptLeads()
    return this.snap
  }

  private async adoptLeads(): Promise<void> {
    if (!this.streamOn || this.remote.on) return
    try {
      if (!(await this.squad(['start', '--help'])).includes('--external')) return
    } catch {
      return
    }
    for (const [project, lead] of Object.entries(this.snap.leads)) {
      if (!ADOPT.has(lead.state) || this.streams.has(project) || !/^[\w.-]+$/.test(project)) continue
      let id = ''
      try {
        id = fs.readFileSync(path.join(this.root, '.claude', 'squad', project, 'lead.id'), 'utf8').trim()
      } catch {
        continue
      }
      if (!/^[\w-]+$/.test(id)) continue
      try {
        await this.squad(['start', project, '--external', id, '--pid', String(process.pid)])
      } catch {
        continue
      }
      this.streams.open(project, id)
      void this.relay(project)
    }
  }

  private async relay(project: string): Promise<void> {
    while (this.streams.has(project) && !this.stopped) {
      let line = ''
      try {
        line = (await this.squad(['wait', project], { timeout: WAIT_TIMEOUT })).trim()
      } catch {
        await new Promise((r) => setTimeout(r, 5000))
        continue
      }
      if (/^replaced\b/.test(line)) return
      if (line && !/^(rearm|asleep)\b/.test(line)) this.streams.say(project, line)
    }
  }

  interruptLead(project: string): void {
    if (!this.streams.interrupt(project)) fail('failed', 'The lead is not running in Flagship', 'lead.interrupt')
  }

  private async lastGood(): Promise<Snapshot> {
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(this.userData, 'last-snapshot.json'), 'utf8')) as Snapshot
      return { ...saved, mrs: {}, jira: {}, settings: { ...saved.settings, remote: this.view() } }
    } catch {
      return this.compose()
    }
  }

  private async detect(): Promise<void> {
    const next = await detectRemote(this.squad)
    if (!next) return
    const was = this.remote.on
    this.remote = next
    this.reader.setRemote(next.on)
    if (was !== next.on) this.offline = false
  }

  private follow(): void {
    this.watcher?.close()
    this.watcher = undefined
    clearTimeout(this.timer)
    clearTimeout(this.poller)
    if (this.stopped) return
    if (this.remote.on) {
      this.poller = setTimeout(() => void this.schedule(() => this.pollOnce()).then(() => this.follow()), this.pollMs)
      return
    }
    const dir = path.join(this.root, '.claude', 'squad')
    if (fs.existsSync(dir)) {
      this.watcher = fs.watch(dir, { recursive: true }, (_ev, name) => {
        if (name) this.changed.add(name)
        clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.schedule(() => this.onChanged()), 400)
      })
    }
  }

  private async pollOnce(): Promise<void> {
    await this.refresh(() => this.reader.poll(++this.ticks % FULL_EVERY === 0))
  }

  private async redetect(): Promise<void> {
    const before = this.remote
    await this.detect()
    const now = this.remote
    if (now.on !== before.on) {
      await this.refresh(() => this.reader.full())
      this.follow()
    } else if (now.host !== before.host || now.user !== before.user || now.paired !== before.paired) await this.publish()
  }

  private async reload(): Promise<void> {
    this.reader = new Reader(this.squad, this.root, this.app)
    this.remote = REMOTE_OFF
    this.offline = false
    await this.publish()
    await this.detect()
  }

  private async load(): Promise<void> {
    try {
      await this.reader.full()
    } catch (e) {
      if (!this.remote.on || !isUnreachable(e)) throw e
      this.offline = true
    }
    await this.publish()
    this.follow()
  }

  private async switchMachine(change: (m: Machines) => void): Promise<void> {
    let error: unknown
    await this.schedule(async () => {
      const before = this.machines.currentId
      try {
        change(this.machines)
      } catch (e) {
        error = e
        return
      }
      try {
        await this.reload()
        if (this.machines.currentId !== 'mac' && !this.remote.on) {
          error = new SourceError({ code: 'failed', message: 'This version of squad cannot work with a server', command: 'machine.switch' })
          this.machines.use(before)
          await this.reload()
        }
        await this.load()
      } catch (e) {
        error = e
      }
    })
    if (error) throw error
  }

  private async refresh(job: () => Promise<void>): Promise<void> {
    try {
      await job()
      this.offline = false
    } catch (e) {
      if (!this.remote.on || !isUnreachable(e)) throw e
      this.offline = true
    }
    await this.publish()
  }

  private view(): RemoteSettings {
    return { on: this.remote.on, host: this.remote.host, user: this.remote.user, paired: this.remote.paired, offline: this.offline }
  }

  async liveTurn(project: string): Promise<LeadLive> {
    if (!/^[\w.-]+$/.test(project)) return IDLE_LIVE
    if (this.streams.has(project)) return this.streams.live(project)
    try {
      return toLive(JSON.parse(await this.squad(['lead-live', project, '--json'])))
    } catch {
      return IDLE_LIVE
    }
  }

  preview(file: string): { mime: string; data: string } {
    if (this.remote.on) fail('not-served-remotely', 'The file is on the server', 'attachment.preview')
    return readPreview(file, { root: this.root, userData: this.userData })
  }

  snapshot(): Snapshot {
    return this.snap
  }

  stop(): void {
    for (const f of this.stops) f()
    this.stopped = true
    this.streams.closeAll()
    this.watcher?.close()
    clearTimeout(this.timer)
    clearTimeout(this.poller)
    clearInterval(this.detector)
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
    for (const id of this.remote.on ? [] : Object.keys(s.projects)) {
      if (s.projects[id].archived) continue
      const folder = projectFolder(this.root, id)
      if (folder.path) s.projects[id].path = folder.path
      if (folder.tests && s.leads[id]) s.leads[id].tests = folder.tests
    }
    const target = s as unknown as Record<string, unknown>
    const entries = await Promise.all(this.areas.flatMap((a) => a.reads ?? []).map((r) => r({ root: this.root, snap: s, remote: this.remote.on }).catch(() => [])))
    for (const list of entries) for (const e of list) setIn(target, e.path, e.value)
    const app = this.app.value
    for (const [k, v] of Object.entries(app.settings)) setIn(target, ['settings', k], v)
    for (const [id, decided] of Object.entries(app.proposals)) {
      const p = s.proposals[id] as RestProposal | undefined
      if (p) s.proposals[id] = { ...p, status: decided }
    }
    if (this.reader.isLegacy) s.settings.thisMac = { ...s.settings.thisMac, version: 'older squad: cards and threads need squad snapshot' }
    const listed = this.machines.list()
    if (listed) {
      s.machine = listed.machine
      Object.assign(s.machines, listed.machines)
      s.machines.mac.current = listed.machine === 'mac'
      if (this.remote.on && !this.remote.paired && listed.machines[listed.machine]) listed.machines[listed.machine].detail = PAIR_HINT
      if (this.offline && listed.machines[listed.machine]) listed.machines[listed.machine].detail = unreachableText(this.remote.host)
    }
    if (this.remote.on) s.settings.remote = this.view()
    for (const e of this.live.values()) setIn(target, e.path, e.value)
    if (!this.remote.on) delete s.settings.remote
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
      remote: () => this.remote.on,
      switchMachine: (change) => this.switchMachine(change),
      root: this.root,
      userData: this.userData,
      setFolder: (key, info) => this.setLive(['folders', key], info),
      setLive: (path, value) => this.setLive(path, value),
      requestId: () => `flagship-${randomUUID()}`,
      now: () => new Date().toISOString(),
    }
    if (cmd.name.startsWith('machine.')) return h(cmd.args, ctx)
    if (cmd.name === 'lead.stop') this.streams.close(String(cmd.args.project))
    try {
      await h(cmd.args, ctx)
    } finally {
      await this.schedule(async () => {
        if (cmd.name === 'remote.pair') await this.detect()
        await this.refresh(async () => {
          await this.reader.full()
          if (/^(ask|mr|jira)\./.test(cmd.name)) await this.reader.refreshQueue(true)
        })
        if (cmd.name === 'remote.pair') this.follow()
      })
    }
  }
}
