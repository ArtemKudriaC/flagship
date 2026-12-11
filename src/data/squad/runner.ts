import { execFile } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { SourceError } from '../source'
import { refuseAttachments, remoteFailure } from './remote'

export interface ExecOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  timeout: number
  maxBuffer: number
  input?: string
}

export interface ExecFailure {
  code: number | string | null
  stdout: string
  stderr: string
  timedOut: boolean
}

export type Exec = (file: string, args: string[], opts: ExecOptions) => Promise<{ stdout: string; stderr: string }>

export const nodeExec: Exec = (file, args, opts) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd: opts.cwd, env: opts.env, timeout: opts.timeout, maxBuffer: opts.maxBuffer },
      (err, stdout, stderr) => {
        if (!err) return resolve({ stdout, stderr })
        const e = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string }
        const failure: ExecFailure = {
          code: typeof e.code === 'number' || typeof e.code === 'string' ? e.code : null,
          stdout,
          stderr,
          timedOut: Boolean(e.killed) && e.signal === 'SIGTERM',
        }
        reject(Object.assign(new Error(stderr || e.message), failure))
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(opts.input ?? '')
  })

export const AGENT_VARIABLES = [
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_JOB_DIR',
  'SQUAD_KEY',
  'SQUAD_PROJECT',
  'SQUAD_ROLE',
  'SQUAD_MACHINE',
]

export function ownerEnv(base: NodeJS.ProcessEnv, root: string): NodeJS.ProcessEnv {
  const home = os.homedir()
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin'), path.join(home, '.cargo', 'bin')]
  const env: NodeJS.ProcessEnv = { ...base, SQUAD_ROOT: root }
  for (const k of AGENT_VARIABLES) delete env[k]
  env.PATH = [base.PATH, ...extra].filter(Boolean).join(':')
  return env
}

export interface RunOptions {
  input?: string
  timeout?: number
}

export type Squad = (args: string[], opts?: RunOptions) => Promise<string>

export const DEFAULT_TIMEOUT = 30000
export const SLOW_TIMEOUT = 240000

const OLD_BINARY = /^usage: squad lease /
const UNSUPPORTED_HERE = /is not supported by this binary/

export function explain(args: string[], e: unknown): SourceError {
  const f = e as Partial<ExecFailure> & { message?: string }
  const text = String(f.stderr || f.message || '').trim()
  if (f.code === 'ENOENT') return new SourceError({ code: 'failed', message: 'squad is not installed on this Mac' })
  if (f.timedOut) return new SourceError({ code: 'failed', message: `squad ${args[0]} took too long` })
  const remote = remoteFailure(f.code, text, args[0])
  if (remote) return remote
  if (OLD_BINARY.test(text)) {
    return new SourceError({ code: 'missing-squad-command', message: `this squad is too old for ${args[0]}`, command: args.join(' ') })
  }
  if (UNSUPPORTED_HERE.test(text)) {
    return new SourceError({ code: 'missing-squad-command', message: `this squad cannot ${args[0]} here`, command: args[0] })
  }
  return new SourceError({ code: 'failed', message: text.slice(0, 400) || `squad ${args[0]} failed` })
}

export function makeSquad(bin: string, root: string, exec: Exec = nodeExec, base: NodeJS.ProcessEnv = process.env, remote: () => boolean = () => false, machine: () => string | undefined = () => undefined): Squad {
  return async (args, opts = {}) => {
    if (remote()) refuseAttachments(args)
    const env = ownerEnv(base, root)
    const file = machine()
    if (file) env.SQUAD_MACHINE = file
    try {
      const { stdout } = await exec(bin, args, {
        cwd: root,
        env,
        timeout: opts.timeout ?? DEFAULT_TIMEOUT,
        maxBuffer: 64e6,
        input: opts.input,
      })
      return stdout
    } catch (e) {
      const f = e as Partial<ExecFailure>
      if (f.code === 3 && f.stdout) return f.stdout
      throw explain(args, e)
    }
  }
}

export const isTimeout = (e: unknown): boolean => e instanceof SourceError && /took too long/.test(e.error.message)
