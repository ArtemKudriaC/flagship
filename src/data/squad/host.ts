import fs from 'node:fs'
import type { Host } from './commands'
import type { OpenMode } from './attach'

export type ToMain = { type: 'open-file'; id: number; path: string; mode: OpenMode }
export type FromMain = { type: 'open-file-done'; id: number; chosen?: string; error?: string }

export function makeHost(post: (m: ToMain) => void): { host: Host; receive(m: FromMain): void } {
  let next = 0
  const waiting = new Map<number, { resolve(chosen?: string): void; reject(e: Error): void }>()
  return {
    host: {
      open: (file, mode) =>
        new Promise<string | undefined>((resolve, reject) => {
          const id = ++next
          waiting.set(id, { resolve, reject })
          post({ type: 'open-file', id, path: file, mode })
        }).then((chosen) => {
          if (mode === 'save' && chosen) fs.copyFileSync(file, chosen)
        }),
    },
    receive: (m) => {
      const w = waiting.get(m.id)
      if (!w) return
      waiting.delete(m.id)
      if (m.error) w.reject(new Error(m.error))
      else w.resolve(m.chosen)
    },
  }
}
