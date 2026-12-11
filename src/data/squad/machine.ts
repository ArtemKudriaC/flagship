import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Machine } from '../../shared/contract'
import { fail } from '../source'
import type { AppState } from './appstate'

export interface Server {
  id: string
  host: string
  user: string
}

export const HOST = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/
export const USER = /^[a-z_][a-z0-9_-]{0,31}$/
export const COPY_NAME = 'machine-remote.yaml'

const MINIMAL = 'apiVersion: squad/v1\nkind: Machine\nmetadata:\n  name: mac\nspec:\n'

export const loginName = (): string => {
  try {
    return os.userInfo().username
  } catch {
    return ''
  }
}

export function checkServer(host: unknown, user?: unknown): Server {
  if (typeof host !== 'string' || !HOST.test(host)) return fail('invalid-command', 'The server address is a host name, an IP address or an ssh alias: letters, digits, dots, dashes and underscores.', 'machine.connect')
  const login = user === undefined || user === '' ? loginName() : user
  if (typeof login !== 'string' || !USER.test(login)) {
    return fail('invalid-command', user === undefined || user === '' ? 'Add the user name for this server, for example squad@host.' : 'The user name is lowercase letters, digits, dashes and underscores, and starts with a letter or an underscore.', 'machine.connect')
  }
  return { id: `${login}@${host}`, host, user: login }
}

export const ownerMachineFile = (env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string =>
  env.SQUAD_MACHINE || path.join(home, '.config', 'squad', 'machine.yaml')

const lineOf = (s: string) => ({ indent: s.length - s.trimStart().length, blank: s.trim() === '' || s.trimStart().startsWith('#') })

export function withRemote(text: string, host: string, user: string): string {
  if (!HOST.test(host) || !USER.test(user)) return fail('invalid-command', 'The server address or user is not valid')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.length ? text.split(/\r?\n/) : []
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  const at = lines.findIndex((l) => /^spec:/.test(l))
  const block = (pad: string) => [`${pad}remote:`, `${pad}  host: "${host}"`, `${pad}  user: "${user}"`]
  if (at < 0) return [...lines, 'spec:', ...block('  ')].join(eol) + eol
  const head = /^spec:[ \t]*(?:#.*)?$/.test(lines[at])
  const empty = /^spec:[ \t]*(?:\{\}|null|~)[ \t]*(?:#.*)?$/.test(lines[at])
  if (!head && !empty) return fail('failed', 'The machine file has a spec this app cannot edit safely. Write it as an indented block.')
  let end = at + 1
  while (end < lines.length && (lineOf(lines[end]).blank || lineOf(lines[end]).indent > 0)) end++
  let last = at
  for (let i = at + 1; i < end; i++) if (!lineOf(lines[i]).blank) last = i
  const first = lines.slice(at + 1, last + 1).find((l) => !lineOf(l).blank)
  const pad = first ? ' '.repeat(lineOf(first).indent) : '  '
  const body = lines.slice(at + 1, last + 1)
  const kept: string[] = []
  for (let i = 0; i < body.length; i++) {
    if (!new RegExp(`^${pad}remote:`).test(body[i])) {
      kept.push(body[i])
      continue
    }
    let to = i
    for (let k = i + 1; k < body.length; k++) {
      if (body[k].trim() === '') continue
      if (lineOf(body[k]).indent <= pad.length) break
      to = k
    }
    i = to
  }
  const out = [...lines.slice(0, at), empty ? 'spec:' : lines[at], ...kept, ...block(pad), ...lines.slice(last + 1)]
  return out.join(eol) + eol
}

function writeOwnerOnly(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600 })
    fs.chmodSync(tmp, 0o600)
    fs.renameSync(tmp, file)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }
}

export class Machines {
  private file = ''

  constructor(private app: AppState, private userData: string, private ownerFile: string) {}

  get servers(): Server[] {
    return this.app.value.servers
  }

  get current(): Server | undefined {
    return this.servers.find((s) => s.id === this.app.value.server)
  }

  get currentId(): string {
    return this.current?.id ?? 'mac'
  }

  path(): string | undefined {
    return this.current && this.file ? this.file : undefined
  }

  private prepare(s: Server): string {
    if (!this.userData) return fail('failed', 'This app has no folder to keep the server settings in')
    let text = MINIMAL
    try {
      text = fs.readFileSync(this.ownerFile, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return fail('failed', 'The machine file of this Mac cannot be read')
    }
    const file = path.join(this.userData, COPY_NAME)
    writeOwnerOnly(file, withRemote(text, s.host, s.user))
    return file
  }

  start(): void {
    const s = this.current
    if (!s) return
    try {
      this.file = this.prepare(s)
    } catch {
      this.file = ''
      this.app.update((d) => void (d.server = ''))
    }
  }

  connect(s: Server): void {
    const file = this.prepare(s)
    this.app.update((d) => {
      if (!d.servers.some((x) => x.id === s.id)) d.servers.push(s)
      d.server = s.id
    })
    this.file = file
  }

  use(id: string): void {
    if (id === 'mac') {
      this.app.update((d) => void (d.server = ''))
      this.file = ''
      return
    }
    const s = this.servers.find((x) => x.id === id)
    if (!s) return fail('not-found', `machine ${id} not found`, 'machine.switch')
    const file = this.prepare(s)
    this.app.update((d) => void (d.server = s.id))
    this.file = file
  }

  list(): { machine: string; machines: Record<string, Machine> } | null {
    if (!this.servers.length) return null
    const machines: Record<string, Machine> = {}
    const cur = this.currentId
    for (const s of this.servers) machines[s.id] = { id: s.id, name: s.host, kind: 'server', detail: `User ${s.user}`, online: true, current: s.id === cur }
    return { machine: cur, machines }
  }
}
