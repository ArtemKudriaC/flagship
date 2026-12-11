import { execFile } from 'node:child_process'
import { ownerEnv } from '../../squad/runner'

export const toolEnv = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => {
  const { SQUAD_ROOT: _r, ...env } = ownerEnv(base, '')
  return base.SQUAD_ROOT === undefined ? env : { ...env, SQUAD_ROOT: base.SQUAD_ROOT }
}

export interface RunOptions {
  cwd?: string
  timeout?: number
}

export function run(file: string, args: string[], opts: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd: opts.cwd, env: toolEnv(), timeout: opts.timeout ?? 30000, maxBuffer: 32e6 }, (err, out, errOut) => {
      if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') reject(new Error(`${file} is not installed on this Mac`))
      else if (err) reject(new Error((errOut || err.message).trim().slice(0, 400)))
      else resolve(out)
    })
  })
}

export const runJson = async <T>(file: string, args: string[], opts: RunOptions = {}): Promise<T> => JSON.parse(await run(file, args, opts)) as T

export async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker))
  return out
}
