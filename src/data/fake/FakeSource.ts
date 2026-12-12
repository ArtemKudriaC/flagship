import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { emptySnapshot, IDLE_LIVE, toLive, type Command, type LeadLive, type Op, type Snapshot } from '../../shared/contract'
import { hideProjects, settingsProjects } from '../hidden'
import { diff, mergePatch, writeOps } from '../snapshot'
import { fail, SourceError, type DataArea, type FakeCtx, type FakeHandler, type FileRule, type Source } from '../source'

export interface FakeOptions {
  fixtures: string
  scenarios: string
  scenario?: string
  areas: DataArea[]
}

const key = (p: string[]) => p.join('\u0000')

export class FakeSource implements Source {
  private model: Snapshot = emptySnapshot()
  private view: Snapshot = this.model
  private overlay: unknown = null
  private root = ''
  private ops: Op[] = []
  private owned = new Map<string, Map<string, string[]>>()
  private offsets = new Map<string, number>()
  private lines = new Map<string, number>()
  private rules: FileRule[]
  private handlers = new Map<string, FakeHandler>()
  private emit: (ops: Op[]) => void = () => {}
  private watcher?: fs.FSWatcher
  private pending = new Set<string>()
  private timer?: NodeJS.Timeout
  private seq = 0

  constructor(private opts: FakeOptions) {
    this.rules = opts.areas.flatMap((a) => a.rules)
    for (const a of opts.areas) for (const [name, h] of Object.entries(a.fake)) this.handlers.set(name, h as FakeHandler)
  }

  async start(emit: (ops: Op[]) => void): Promise<Snapshot> {
    this.emit = emit
    this.load()
    if (this.opts.scenario) this.loadScenario(this.opts.scenario)
    this.settle()
    this.ops = []
    return this.view
  }

  private load(): void {
    this.watcher?.close()
    clearTimeout(this.timer)
    this.pending.clear()
    const live = process.env.FLAGSHIP_FAKE_ROOT
    if (live) this.root = live
    else {
      if (this.root) fs.rmSync(this.root, { recursive: true, force: true })
      this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-fake-'))
      if (fs.existsSync(this.opts.fixtures)) fs.cpSync(this.opts.fixtures, this.root, { recursive: true })
    }
    this.model = emptySnapshot()
    this.view = this.model
    this.owned.clear()
    this.offsets.clear()
    this.lines.clear()
    for (const rel of fs.readdirSync(this.root, { recursive: true }) as string[]) {
      if (fs.statSync(path.join(this.root, rel)).isFile()) this.ingest(rel.split(path.sep).join('/'))
    }
    this.ops = []
    this.watcher = fs.watch(this.root, { recursive: true }, (_ev, name) => {
      if (!name) return
      this.pending.add(name.split(path.sep).join('/'))
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.drain(), 8)
    })
  }

  liveTurn(project: string): LeadLive {
    if (!/^[\w.-]+$/.test(project)) return IDLE_LIVE
    try {
      return toLive(JSON.parse(fs.readFileSync(path.join(this.root, 'lead-live', `${project}.json`), 'utf8')))
    } catch {
      return IDLE_LIVE
    }
  }

  snapshot(): Snapshot {
    return this.view
  }

  stop(): void {
    this.watcher?.close()
    clearTimeout(this.timer)
  }

  async run(cmd: Command): Promise<void> {
    if (cmd.name === 'test.setScenario') {
      this.setScenario(String(cmd.args.name))
      return
    }
    const h = this.handlers.get(cmd.name)
    if (!h) fail('failed', `no fake handler for ${cmd.name}`, cmd.name)
    try {
      h!(cmd.args, this.ctx())
    } catch (e) {
      if (e instanceof SourceError) throw e
      fail('failed', e instanceof Error ? e.message : String(e), cmd.name)
    }
    this.flush()
  }

  setScenario(name: string): void {
    if (!/^[a-z0-9-]+$/.test(name)) fail('invalid-command', 'bad scenario name')
    if (!process.env.FLAGSHIP_FAKE_ROOT) this.load()
    this.loadScenario(name)
    this.emit(Object.entries(this.view).map(([k, v]) => ({ p: [k], v })))
  }

  private loadScenario(name: string): void {
    if (name === 'base') this.overlay = null
    else {
      const file = path.join(this.opts.scenarios, `${name}.json`)
      if (!fs.existsSync(file)) fail('not-found', `no scenario ${name}`)
      this.overlay = JSON.parse(fs.readFileSync(file, 'utf8'))
    }
    this.view = this.model
    this.settle()
    this.ops = []
  }

  private drain(): void {
    for (const rel of this.pending) this.ingest(rel)
    this.pending.clear()
    this.flush()
  }

  private settle(): Op[] {
    const base = (this.overlay ? mergePatch(this.model, this.overlay) : this.model) as Snapshot
    const hiding = (base.settings.hiddenProjects ?? []).length > 0
    if (this.overlay || hiding) {
      const next = structuredClone(hideProjects(base))
      const before = this.view === this.model ? [...this.ops] : []
      const ops = [...before, ...diff(this.view, next)]
      this.view = next
      this.ops = []
      return ops
    }
    writeOps(this.model as any, ['settings', 'projects'], settingsProjects(this.model), this.ops)
    const ops = this.view === this.model ? this.ops : diff(this.view, this.model)
    this.view = this.model
    this.ops = []
    return ops
  }

  private flush(): void {
    const ops = this.settle()
    if (ops.length) this.emit(ops)
  }

  private release(rel: string, keep?: Set<string>): void {
    const mine = this.owned.get(rel)
    if (!mine) return
    for (const [k, p] of mine) {
      if (keep?.has(k)) continue
      writeOps(this.model as any, p, undefined, this.ops)
      mine.delete(k)
    }
  }

  private put(rel: string, entries: { path: string[]; value: unknown }[]): void {
    let mine = this.owned.get(rel)
    if (!mine) this.owned.set(rel, (mine = new Map()))
    for (const e of entries) {
      mine.set(key(e.path), e.path)
      writeOps(this.model as any, e.path, e.value, this.ops)
    }
  }

  private ingest(rel: string): void {
    const rule = this.rules.find((r) => r.pattern.test(rel))
    if (!rule) return
    const m = rel.match(rule.pattern)!
    const file = path.join(this.root, rel)
    if (!fs.existsSync(file)) {
      this.release(rel)
      this.offsets.delete(rel)
      this.lines.delete(rel)
      return
    }
    if (rule.line) return this.tail(rel, file, m, rule)
    if (!rule.json) return
    let data: unknown
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return
    }
    const entries = rule.json(m, data)
    this.release(rel, new Set(entries.map((e) => key(e.path))))
    this.put(rel, entries)
  }

  private tail(rel: string, file: string, m: RegExpMatchArray, rule: FileRule): void {
    const size = fs.statSync(file).size
    let off = this.offsets.get(rel) ?? 0
    if (size < off) {
      this.release(rel)
      off = 0
      this.lines.set(rel, 0)
    }
    if (size === off) return
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(size - off)
    fs.readSync(fd, buf, 0, buf.length, off)
    fs.closeSync(fd)
    const end = buf.lastIndexOf(10)
    if (end < 0) return
    this.offsets.set(rel, off + end + 1)
    let n = this.lines.get(rel) ?? 0
    for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
      if (!line.trim()) continue
      n++
      try {
        this.put(rel, rule.line!(m, JSON.parse(line), n))
      } catch {
        continue
      }
    }
    this.lines.set(rel, n)
  }

  private ctx(): FakeCtx {
    const abs = (rel: string) => {
      const p = path.resolve(this.root, rel)
      if (!p.startsWith(this.root + path.sep)) fail('invalid-command', 'path escapes the root')
      return p
    }
    return {
      snap: this.model,
      now: () => new Date().toISOString(),
      uid: (prefix) => `${prefix}${Date.now().toString(36)}${(this.seq++).toString(36)}`,
      read: (rel) => {
        try {
          return JSON.parse(fs.readFileSync(abs(rel), 'utf8'))
        } catch {
          return undefined
        }
      },
      write: (rel, data) => {
        const f = abs(rel)
        fs.mkdirSync(path.dirname(f), { recursive: true })
        fs.writeFileSync(f + '.tmp', JSON.stringify(data, null, 2))
        fs.renameSync(f + '.tmp', f)
        this.ingest(rel)
      },
      append: (rel, rec) => {
        const f = abs(rel)
        fs.mkdirSync(path.dirname(f), { recursive: true })
        fs.appendFileSync(f, JSON.stringify(rec) + '\n')
        this.ingest(rel)
      },
      remove: (rel) => {
        fs.rmSync(abs(rel), { force: true })
        this.ingest(rel)
      },
      list: (dir) => {
        try {
          return fs.readdirSync(abs(dir))
        } catch {
          return []
        }
      },
    }
  }
}
