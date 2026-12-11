import { spawn as nodeSpawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Limits } from '../../shared/contract'
import type { RestLimits } from '../../shared/contract-rest'
import { ownerEnv } from './runner'

export const USAGE_ARGS = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--model',
  'haiku',
  '--setting-sources',
  'project',
]

export const USAGE_REQUEST_ID = 'flagship_usage'
export const USAGE_TIMEOUT_MS = 20_000
export const REFRESH_EVERY_MS = 5 * 60_000
export const OPEN_REFRESH_MS = 60_000
const FIRST_DELAY_MS = 1_000
const LOW_BELOW = 20

export const usageRequestLine = (): string =>
  JSON.stringify({ request: { skip_behaviors: true, subtype: 'get_usage' }, request_id: USAGE_REQUEST_ID, type: 'control_request' }) + '\n'

export interface UsageChild {
  stdin: { write(s: string): unknown; on?(ev: 'error', cb: () => void): unknown }
  stdout: { on(ev: 'data', cb: (d: Buffer | string) => void): unknown }
  on(ev: 'error' | 'exit', cb: () => void): unknown
  kill(): unknown
}

export type UsageSpawn = (file: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv }) => UsageChild

export const nodeUsageSpawn: UsageSpawn = (file, args, opts) =>
  nodeSpawn(file, args, { cwd: opts.cwd, env: opts.env, stdio: ['pipe', 'pipe', 'ignore'] }) as unknown as UsageChild

export function findClaude(pathVar: string | undefined, home = os.homedir()): string | null {
  const dirs = [...(pathVar ?? '').split(':'), path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
  for (const d of dirs) {
    if (!d) continue
    const file = path.join(d, 'claude')
    try {
      fs.accessSync(file, fs.constants.X_OK)
      return file
    } catch {
      continue
    }
  }
  return null
}

export interface ReadOptions {
  spawn?: UsageSpawn
  env?: NodeJS.ProcessEnv
  claude?: string | null
  timeout?: number
}

export function readUsage(opts: ReadOptions = {}): Promise<unknown | null> {
  const env = ownerEnv(opts.env ?? process.env, '')
  delete env.SQUAD_ROOT
  const claude = opts.claude === undefined ? findClaude(env.PATH) : opts.claude
  if (!claude) return Promise.resolve(null)
  const spawn = opts.spawn ?? nodeUsageSpawn
  return new Promise((resolve) => {
    let done = false
    let child: UsageChild | undefined
    let timer: NodeJS.Timeout | undefined
    const finish = (body: unknown | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try {
        child?.kill()
      } finally {
        resolve(body)
      }
    }
    timer = setTimeout(() => finish(null), opts.timeout ?? USAGE_TIMEOUT_MS)
    try {
      child = spawn(claude, USAGE_ARGS, { cwd: os.tmpdir(), env })
    } catch {
      return finish(null)
    }
    let buf = ''
    child.stdout.on('data', (d) => {
      buf += String(d)
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        let o: any
        try {
          o = JSON.parse(line)
        } catch {
          continue
        }
        if (o?.type !== 'control_response' || o.response?.request_id !== USAGE_REQUEST_ID) continue
        return finish(o.response.subtype === 'success' ? (o.response.response ?? null) : null)
      }
    })
    child.on('error', () => finish(null))
    child.on('exit', () => finish(null))
    child.stdin.on?.('error', () => finish(null))
    try {
      child.stdin.write(usageRequestLine())
    } catch {
      finish(null)
    }
  })
}

export interface UsageWindow {
  key: 'five_hour' | 'seven_day'
  left: number
  resets: Date | null
}

export const percentLeft = (used: number): number => Math.round(100 - Math.min(100, Math.max(0, used)))

export function parseUsage(body: unknown): UsageWindow[] | null {
  const limits = (body as { rate_limits?: Record<string, unknown> } | null)?.rate_limits
  if (!limits || typeof limits !== 'object') return null
  const out: UsageWindow[] = []
  for (const key of ['five_hour', 'seven_day'] as const) {
    const w = limits[key] as { utilization?: unknown; resets_at?: unknown } | null | undefined
    if (!w || typeof w.utilization !== 'number' || !Number.isFinite(w.utilization)) continue
    const at = typeof w.resets_at === 'string' ? new Date(w.resets_at) : null
    out.push({ key, left: percentLeft(w.utilization), resets: at && !Number.isNaN(at.getTime()) ? at : null })
  }
  return out.length ? out : null
}

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long' })
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

export function resetWhen(raw: Date | null, now: Date): string {
  if (!raw) return ''
  const at = new Date(Math.round(raw.getTime() / 60_000) * 60_000)
  return sameDay(at, now) ? `at ${clock(at)}` : `${day(at)} ${clock(at)}`
}

const LABELS = { five_hour: 'Claude Code, 5 hours', seven_day: 'Claude Code, this week' }

export const unknownLimits = (): RestLimits => ({ percentLeft: 0, state: 'ok', refill: '', startsLeft: 0, windows: [], unknown: true })

export function buildLimits(windows: UsageWindow[] | null, now: Date): RestLimits {
  if (!windows) return unknownLimits()
  const lowest = windows.reduce((a, b) => (b.left < a.left ? b : a))
  const state: Limits['state'] = lowest.left <= 0 ? 'used' : lowest.left < LOW_BELOW ? 'low' : 'ok'
  const week = windows.find((w) => w.key === 'seven_day') ?? windows[0]
  const when = resetWhen(lowest.resets, now)
  return {
    percentLeft: week.left,
    state,
    refill: state === 'ok' || !when ? '' : `Refills ${when}`,
    startsLeft: 0,
    windows: (windows.some((w) => w.key === 'five_hour') || !windows.some((w) => w.key === 'seven_day') ? windows : [{ key: 'five_hour' as const, left: 100, resets: null }, ...windows]).map((w) => {
      const r = resetWhen(w.resets, now)
      return { label: LABELS[w.key], percentLeft: w.left, resets: r ? `resets ${r}` : '' }
    }),
  }
}

export class UsagePoller {
  private last = 0
  private pending: Promise<void> | null = null
  private known = false
  private timer?: NodeJS.Timeout
  private first?: NodeJS.Timeout

  constructor(
    private set: (limits: RestLimits) => void,
    private read: () => Promise<unknown | null> = () => readUsage(),
    private now: () => number = Date.now,
  ) {}

  start(): () => void {
    this.set(unknownLimits())
    this.first = setTimeout(() => void this.refresh(), FIRST_DELAY_MS)
    this.timer = setInterval(() => void this.refresh(), REFRESH_EVERY_MS)
    return () => {
      clearTimeout(this.first)
      clearInterval(this.timer)
    }
  }

  refresh(minGap = 0): Promise<void> {
    if (this.pending) return this.pending
    if (this.now() - this.last < minGap) return Promise.resolve()
    this.last = this.now()
    this.pending = this.read()
      .then((body) => {
        const windows = parseUsage(body)
        if (windows) this.known = true
        if (windows || !this.known) this.set(buildLimits(windows, new Date(this.now())))
      })
      .catch(() => undefined)
      .finally(() => {
        this.pending = null
      })
    return this.pending
  }
}
