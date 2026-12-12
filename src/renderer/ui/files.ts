import { useEffect, useState } from 'react'
import type { Attachment } from '../../shared/contract'
import { send } from '../store'

export type Picked = Attachment & { path?: string; data?: string }

const PASTE_MAX = 20 * 1024 * 1024
const IMAGE = /\.(png|jpe?g|gif|webp)$/i
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

const pathOf = (f: File): string => {
  const fl = (window as unknown as { flagship?: { pathOf?: (f: File) => string } }).flagship
  try {
    return fl?.pathOf?.(f) || (f as File & { path?: string }).path || ''
  } catch {
    return ''
  }
}

const base64 = async (f: File): Promise<string> => {
  const bytes = new Uint8Array(await f.arrayBuffer())
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

export async function pickFiles(list: Iterable<File> | null): Promise<Picked[]> {
  if (!list) return []
  const stamp = Date.now()
  return Promise.all(
    [...list].map(async (f, i): Promise<Picked> => {
      const path = pathOf(f)
      const data = !path && f.size > 0 && f.size <= PASTE_MAX ? await base64(f) : ''
      return {
        id: `${stamp}-${i}`,
        name: f.name || 'pasted.png',
        kind: f.type.startsWith('image/') ? 'image' : f.name.endsWith('.pdf') ? 'pdf' : 'table',
        size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
        ...(path ? { path } : {}),
        ...(data ? { data } : {}),
      }
    }),
  )
}

export const pastedFiles = (e: { clipboardData: DataTransfer | null }): File[] => [...(e.clipboardData?.files ?? [])]

const cache = new Map<string, Promise<string | null>>()
const LIMIT = 60

const load = (path: string): Promise<string | null> => {
  const hit = cache.get(path)
  if (hit) return hit
  const p = send({ name: 'attachment.preview', args: { path } }).then((r) => {
    if (!r.ok) return null
    const d = r.data as { mime?: string; data?: string } | undefined
    return d?.mime && d.data ? `data:${d.mime};base64,${d.data}` : null
  })
  cache.set(path, p)
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value as string)
  return p
}

export function usePreview(a: Attachment): string | null {
  const { path, data, name } = a as Picked
  const ext = name.match(IMAGE)?.[1]?.toLowerCase()
  const inline = data && ext ? `data:${MIME[ext]};base64,${data}` : null
  const [src, setSrc] = useState<string | null>(inline)
  useEffect(() => {
    if (inline || !path || !ext || a.kind !== 'image') return
    let live = true
    void load(path).then((v) => live && setSrc(v))
    return () => {
      live = false
    }
  }, [path, inline, ext, a.kind])
  return inline ?? src
}
