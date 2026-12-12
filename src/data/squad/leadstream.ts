import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { IDLE_LIVE, type LeadLive, type LiveTodo } from '../../shared/contract'

type Ev = Record<string, unknown>
const rec = (v: unknown): Ev => (v && typeof v === 'object' ? (v as Ev) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const STATUS = new Set(['pending', 'in_progress', 'completed'])
const TASK_TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TodoWrite', 'ToolSearch', 'TaskList', 'TaskGet'])

export function stepText(name: string, input: Ev): string {
  const file = str(input.file_path) || str(input.path) || str(input.notebook_path)
  if (name === 'Bash') return str(input.description) || str(input.command).slice(0, 120)
  if (name === 'Monitor') return `Waiting: ${str(input.description) || 'events'}`
  if (file && /^(Read|Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return `${name} ${path.basename(file)}`
  if (name === 'Grep' || name === 'Glob') return `Search ${str(input.pattern)}`.slice(0, 120)
  if (name === 'WebFetch') return `Read ${str(input.url)}`.slice(0, 120)
  if (name === 'WebSearch') return `Search the web: ${str(input.query)}`.slice(0, 120)
  if (name === 'Agent' || name === 'Task') return `Agent: ${str(input.description)}`
  if (name === 'Skill') return `Skill ${str(input.skill)}`
  return name
}

function applyTodos(todos: LiveTodo[], name: string, input: Ev, toolId: string): LiveTodo[] {
  if (name === 'TodoWrite' && Array.isArray(input.todos)) {
    return input.todos.map((t, i) => {
      const r = rec(t)
      const status = STATUS.has(str(r.status)) ? (str(r.status) as LiveTodo['status']) : 'pending'
      return { id: String(i + 1), text: str(r.status) === 'in_progress' ? str(r.activeForm) || str(r.content) : str(r.content), status }
    })
  }
  if (name === 'TaskCreate') return [...todos, { id: `tu:${toolId}`, text: str(input.subject), status: 'pending' }]
  if (name === 'TaskUpdate') {
    const id = String(input.taskId ?? '')
    const status = str(input.status)
    if (status === 'deleted') return todos.filter((t) => t.id !== id)
    return todos.map((t) => (t.id === id ? { ...t, status: STATUS.has(status) ? (status as LiveTodo['status']) : t.status, text: str(input.subject) || t.text } : t))
  }
  return todos
}

export function reduceLive(s: LeadLive, e: Ev, now = new Date().toISOString()): LeadLive {
  if (e.parent_tool_use_id) return s
  if (e.type === 'stream_event') {
    const ev = rec(e.event)
    const block = rec(ev.content_block)
    const delta = rec(ev.delta)
    if (ev.type === 'content_block_start' && block.type === 'text') return { ...s, done: false, text: '' }
    if (ev.type === 'content_block_delta' && delta.type === 'text_delta') return { ...s, done: false, text: (s.text + str(delta.text)).slice(-8000) }
    return s
  }
  if (e.type === 'assistant') {
    let next: LeadLive = { ...s, done: false, todos: s.todos ?? [] }
    for (const raw of (rec(e.message).content as unknown[]) ?? []) {
      const b = rec(raw)
      if (b.type === 'text') next.text = str(b.text).slice(-8000)
      if (b.type !== 'tool_use') continue
      const name = str(b.name)
      const input = rec(b.input)
      next.todos = applyTodos(next.todos ?? [], name, input, str(b.id))
      if (!TASK_TOOLS.has(name)) next = { ...next, steps: [...next.steps, { ts: now, text: stepText(name, input) }].slice(-50) }
    }
    return next
  }
  if (e.type === 'user') {
    const content = rec(e.message).content
    if (!Array.isArray(content)) return s
    let todos = s.todos ?? []
    for (const raw of content) {
      const b = rec(raw)
      const text = typeof b.content === 'string' ? b.content : ''
      const m = /^Task #(\d+) created/.exec(text)
      if (b.type === 'tool_result' && m) todos = todos.map((t) => (t.id === `tu:${str(b.tool_use_id)}` ? { ...t, id: m[1] } : t))
    }
    return todos === s.todos ? s : { ...s, todos }
  }
  if (e.type === 'result') return { ...s, done: true }
  return s
}

export function cleanEnv(env: NodeJS.ProcessEnv, project: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, SQUAD_PROJECT: project }
  for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'SQUAD_ROLE', 'SQUAD_KEY', 'SQUAD_THREAD']) delete out[k]
  return out
}

export function streamArgs(session: string): string[] {
  return ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose', '--permission-mode', 'auto', '--resume', session]
}

interface Lead {
  child: ChildProcess
  live: LeadLive
  timer?: NodeJS.Timeout
  queued: boolean
}

export interface StreamOptions {
  bin: string
  root: string
  env?: NodeJS.ProcessEnv
  onLive: (project: string, live: LeadLive | undefined) => void
  throttleMs?: number
}

export class LeadStreams {
  private leads = new Map<string, Lead>()
  private stamp = 0

  constructor(private o: StreamOptions) {}

  has(project: string): boolean {
    return this.leads.has(project)
  }

  live(project: string): LeadLive {
    return this.leads.get(project)?.live ?? IDLE_LIVE
  }

  open(project: string, session: string): void {
    if (this.leads.has(project)) return
    const child = spawn(this.o.bin, streamArgs(session), { cwd: this.o.root, env: cleanEnv(this.o.env ?? process.env, project), stdio: ['pipe', 'pipe', 'ignore'] })
    const lead: Lead = { child, live: { ...IDLE_LIVE, stream: true, todos: [] }, queued: false }
    this.leads.set(project, lead)
    let buf = ''
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (d: string) => {
      buf += d
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        if (!line.trim()) continue
        try {
          lead.live = reduceLive(lead.live, JSON.parse(line) as Ev)
        } catch {
          continue
        }
        this.push(project, lead)
      }
    })
    child.on('error', () => this.drop(project, child))
    child.on('exit', () => this.drop(project, child))
    this.o.onLive(project, lead.live)
  }

  say(project: string, text: string): boolean {
    const lead = this.leads.get(project)
    if (!lead?.child.stdin?.writable) return false
    lead.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`)
    lead.live = { ...lead.live, steps: [], text: '', done: false, turn: String(++this.stamp) }
    this.push(project, lead, true)
    return true
  }

  interrupt(project: string): boolean {
    const lead = this.leads.get(project)
    if (!lead?.child.stdin?.writable) return false
    lead.child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: `stop-${++this.stamp}`, request: { subtype: 'interrupt' } })}\n`)
    return true
  }

  close(project: string): void {
    const lead = this.leads.get(project)
    if (!lead) return
    lead.child.stdin?.end()
    const kill = setTimeout(() => lead.child.kill(), 3000)
    kill.unref()
    this.drop(project, lead.child)
  }

  closeAll(): void {
    for (const p of [...this.leads.keys()]) this.close(p)
  }

  private drop(project: string, child: ChildProcess): void {
    const lead = this.leads.get(project)
    if (lead?.child !== child) return
    clearTimeout(lead.timer)
    this.leads.delete(project)
    this.o.onLive(project, undefined)
  }

  private push(project: string, lead: Lead, now = false): void {
    if (now || lead.live.done) {
      clearTimeout(lead.timer)
      lead.timer = undefined
      this.o.onLive(project, lead.live)
      return
    }
    if (lead.timer) return
    lead.timer = setTimeout(() => {
      lead.timer = undefined
      if (this.leads.get(project) === lead) this.o.onLive(project, lead.live)
    }, this.o.throttleMs ?? 80)
  }
}
