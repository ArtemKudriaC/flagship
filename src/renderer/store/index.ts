import { create } from 'zustand'
import { emptySnapshot, removal, type Command, type CommandError, type CommandName, type Op, type Patch, type Snapshot, type ToData, type ToRenderer } from '../../shared/contract'

export interface Toast { id: number; text: string }

interface State {
  snap: Snapshot
  connected: boolean
  cached: boolean
  toasts: Toast[]
}

export const useStore = create<State>(() => ({ snap: emptySnapshot(), connected: false, cached: false, toasts: [] }))

type Obj = Record<string, unknown>

function setIn(node: unknown, path: string[], i: number, value: unknown): unknown {
  if (i === path.length) return value
  const base: Obj = node && typeof node === 'object' && !Array.isArray(node) ? (node as Obj) : {}
  const next = setIn(base[path[i]], path, i + 1, value)
  const out = { ...base }
  if (next === undefined) delete out[path[i]]
  else out[path[i]] = next
  return out
}

const ENTITY_MAPS = new Set(['machines', 'projects', 'leads', 'cards', 'queue', 'asks', 'threads', 'messages', 'jira', 'mrs', 'proposals', 'chief', 'folders'])

export function applyOps(snap: Snapshot, ops: Op[]): Snapshot {
  let cur: unknown = snap
  for (const op of ops) cur = setIn(cur, op.p, 0, op.d === 1 || (op.p.length === 2 && op.v === null && ENTITY_MAPS.has(op.p[0])) ? undefined : op.v)
  return cur as Snapshot
}

function readIn(root: unknown, path: string[]): unknown {
  let cur = root
  for (const k of path) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Obj)[k]
  }
  return cur
}

export const REMOTE_REASON = 'Not available while squad runs on the server'

export const useRemoteOn = (): boolean => useStore((s) => s.snap.settings.remote?.on ?? false)

export const set = (path: string[], v: unknown): Op => (v === undefined ? removal(path) : { p: path, v })

export const DOWN_TEXT = 'Squad is not responding'

let port: MessagePort | null = null
let down = false
let nextId = 1
const waiting = new Map<number, (r: { ok: true; data?: unknown } | { ok: false; error: CommandError }) => void>()
let toastId = 1

export function toast(text: string): void {
  if (text === DOWN_TEXT && useStore.getState().toasts.some((t) => t.text === text)) return
  const id = toastId++
  useStore.setState((s) => ({ toasts: [...s.toasts, { id, text }] }))
  setTimeout(() => useStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3500)
}

function onMessage(m: ToRenderer): void {
  if (m.t === 'snapshot') useStore.setState({ snap: m.snap, connected: true, cached: m.cached })
  else if (m.t === 'patch') {
    if (m.patch.ops.length) useStore.setState((s) => ({ snap: applyOps(s.snap, (m.patch as Patch).ops), cached: false }))
    else useStore.setState({ cached: false })
  } else {
    const done = waiting.get(m.id)
    waiting.delete(m.id)
    done?.(m.ok ? { ok: true, data: m.data } : { ok: false, error: m.error })
  }
}

function failPending(): void {
  const all = [...waiting.values()]
  waiting.clear()
  for (const done of all) done({ ok: false, error: { code: 'failed', message: DOWN_TEXT } })
}

export function dataDown(): void {
  const old = port
  port = null
  down = true
  if (old) {
    old.onmessage = null
    old.close()
  }
  failPending()
  toast(DOWN_TEXT)
}

export function attachPort(next: MessagePort): void {
  if (port) {
    port.onmessage = null
    port.close()
    failPending()
  }
  port = next
  down = false
  next.onmessage = (ev) => onMessage(ev.data as ToRenderer)
  next.addEventListener('close', () => {
    if (port === next) dataDown()
  })
  next.postMessage({ t: 'hello' } satisfies ToData)
}

export function connect(): void {
  const fl = (window as unknown as { flagship?: { ready(): void } }).flagship
  if (!fl) return
  window.addEventListener('message', (e) => {
    if (e.data === 'flagship-data-down') dataDown()
    else if (e.data === 'flagship-port' && e.ports[0]) attachPort(e.ports[0])
  })
  fl.ready()
}

export const sentLog: string[] = []

export function send(cmd: Command): Promise<{ ok: true; data?: unknown } | { ok: false; error: CommandError }> {
  return new Promise((resolve) => {
    if (!port) return resolve({ ok: false, error: { code: 'failed', message: down ? DOWN_TEXT : 'The data layer is not connected' } })
    sentLog.push(cmd.name)
    const id = nextId++
    waiting.set(id, resolve)
    port.postMessage({ t: 'cmd', id, cmd } satisfies ToData)
  })
}

export function errorText(e: CommandError): string {
  return e.code === 'missing-squad-command' ? `Squad cannot do this yet (${e.command ?? 'unknown command'})` : e.message
}

export async function dispatch(
  name: CommandName,
  args: Record<string, unknown>,
  optimistic?: (snap: Snapshot) => Op[],
): Promise<boolean> {
  const snap = useStore.getState().snap
  const ops = optimistic ? optimistic(snap) : []
  const undo: Op[] = ops.map((o) => {
    const before = readIn(snap, o.p)
    return before === undefined ? removal(o.p) : { p: o.p, v: before }
  }).reverse()
  if (ops.length) useStore.setState((s) => ({ snap: applyOps(s.snap, ops) }))
  const r = await send({ name, args })
  if (r.ok) return true
  if (undo.length) useStore.setState((s) => ({ snap: applyOps(s.snap, undo) }))
  toast(errorText(r.error))
  return false
}

export function exposeForTests(): void {
  const fl = (window as unknown as { flagship?: { e2e?: boolean } }).flagship
  if (fl?.e2e) (window as unknown as Record<string, unknown>).__flagship = { store: useStore, dispatch, send, sent: sentLog }
}
