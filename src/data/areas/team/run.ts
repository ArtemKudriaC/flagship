import { execFile } from 'node:child_process'

export interface RunOptions {
  cwd?: string
  timeout?: number
}

export function run(file: string, args: string[], opts: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd: opts.cwd, timeout: opts.timeout ?? 30000, maxBuffer: 32e6 }, (err, out, errOut) => {
      if (err) reject(new Error((errOut || err.message).trim().slice(0, 400)))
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
