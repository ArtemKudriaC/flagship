import type { RemoteSettings } from '../../shared/contract'
import { fail, SourceError } from '../source'
import type { Squad } from './runner'

export const REMOTE_OFF: RemoteSettings = { on: false, host: '', user: '', paired: false, offline: false }

export const NOT_SERVED_TEXT = 'This runs on the server and is not available from this Mac.'
export const ATTACH_TEXT = 'Files cannot be sent while squad runs on the server.'
export const unreachableText = (host: string): string => `Cannot reach ${host}. Check the connection and try again.`

const UNREACHABLE = /squad: could not reach (\S+) over ssh/
const NOT_SERVED = /runs on the server; this machine forwards to \S+/
const USAGE = /^usage:|unknown command|unrecognized|not a squad command/i
const DETECT_TIMEOUT = 10000
const PAIR_TIMEOUT = 30000

export function remoteFailure(code: unknown, text: string, command: string): SourceError | null {
  if (code === 255) {
    const host = UNREACHABLE.exec(text)?.[1]
    if (host) return new SourceError({ code: 'unreachable', message: unreachableText(host.replace(/[.,;:]+$/, '')), command })
  }
  if (code === 1 && NOT_SERVED.test(text)) return new SourceError({ code: 'not-served-remotely', message: NOT_SERVED_TEXT, command })
  return null
}

export const isUnreachable = (e: unknown): boolean => e instanceof SourceError && e.error.code === 'unreachable'

export const refusesAttachments = (args: string[]): boolean => args[0] === 'post' && args.some((a) => a === '--attach' || a.startsWith('--attach='))

export function refuseAttachments(args: string[]): void {
  if (refusesAttachments(args)) fail('not-served-remotely', ATTACH_TEXT, 'post')
}

export function deviceName(text: unknown): string {
  const base = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 32)
    .replace(/-+$/, '')
  return base || 'this-mac'
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export async function detectRemote(squad: Squad): Promise<RemoteSettings | null> {
  let out: string
  try {
    out = await squad(['remote', '--json'], { timeout: DETECT_TIMEOUT })
  } catch (e) {
    if (!(e instanceof SourceError)) return null
    if (e.error.code === 'missing-squad-command') return REMOTE_OFF
    if (e.error.code === 'failed' && (USAGE.test(e.error.message) || /machine\.yaml:\d+:/.test(e.error.message))) return REMOTE_OFF
    return null
  }
  try {
    const v = JSON.parse(out) as Record<string, unknown>
    if (!v || typeof v !== 'object' || v.remote !== true) return REMOTE_OFF
    return { on: true, host: str(v.host), user: str(v.user), paired: v.paired === true, offline: false }
  } catch {
    return REMOTE_OFF
  }
}

export async function pairThisMac(squad: Squad, name: unknown): Promise<string> {
  const out = await squad(['pair', deviceName(name), '--json'], { timeout: PAIR_TIMEOUT })
  let command: unknown
  try {
    command = (JSON.parse(out) as { command?: unknown }).command
  } catch {
    command = undefined
  }
  if (typeof command !== 'string' || !command.trim() || /[\r\n]/.test(command)) return fail('failed', 'squad pair gave an answer this app cannot read')
  return command.trim()
}
