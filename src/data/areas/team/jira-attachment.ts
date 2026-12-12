export const MAX_IMAGE = 10 * 1024 * 1024
const MAX_HOPS = 5
const CACHE_ITEMS = 16
const CACHE_BYTES = 24 * 1024 * 1024
const HOSTS = ['atlassian.net', 'atlassian.com', 'atl-paas.net']

export type AttachmentFailure = 'too-large' | 'not-image' | 'failed'

export const ATTACHMENT_TEXT: Record<AttachmentFailure, string> = {
  'too-large': 'This image is too large to show here',
  'not-image': 'This file cannot be shown here',
  failed: 'Jira did not return this attachment',
}

export class AttachmentError extends Error {
  constructor(public reason: AttachmentFailure) {
    super(ATTACHMENT_TEXT[reason])
  }
}

export interface AttachmentData {
  mime: string
  data: string
}

export function allowedHost(url: URL, site: URL): boolean {
  if (url.protocol !== 'https:') return false
  if (url.origin === site.origin) return true
  return HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
}

export function sniffImage(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (b.length > 8 && b[0] === 0x89 && at(1, 'PNG') && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length > 6 && at(0, 'GIF8')) return 'image/gif'
  if (b.length > 12 && at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp'
  return null
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_IMAGE) {
    await res.body?.cancel().catch(() => undefined)
    throw new AttachmentError('too-large')
  }
  const reader = res.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > MAX_IMAGE) {
      await reader.cancel().catch(() => undefined)
      throw new AttachmentError('too-large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

export async function fetchAttachment(
  siteUrl: string,
  authorization: string,
  id: string,
  thumb: boolean,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<AttachmentData> {
  let site: URL
  try {
    site = new URL(siteUrl)
  } catch {
    throw new AttachmentError('failed')
  }
  if (site.protocol !== 'https:' || !/^\d{1,18}$/.test(id)) throw new AttachmentError('failed')
  let url = new URL(`/rest/api/3/attachment/${thumb ? 'thumbnail' : 'content'}/${id}`, site.origin)
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    let res: Response
    try {
      res = await doFetch(url.href, {
        redirect: 'manual',
        headers: url.origin === site.origin ? { Authorization: authorization, Accept: '*/*' } : { Accept: '*/*' },
        signal: AbortSignal.timeout(30000),
      })
    } catch {
      throw new AttachmentError('failed')
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => undefined)
      const where = res.headers.get('location')
      let next: URL
      try {
        next = new URL(where ?? '', url)
      } catch {
        throw new AttachmentError('failed')
      }
      if (!allowedHost(next, site)) throw new AttachmentError('failed')
      url = next
      continue
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined)
      throw new AttachmentError('failed')
    }
    let bytes: Uint8Array
    try {
      bytes = await readCapped(res)
    } catch (e) {
      throw e instanceof AttachmentError ? e : new AttachmentError('failed')
    }
    const mime = sniffImage(bytes)
    if (!mime) throw new AttachmentError('not-image')
    return { mime, data: Buffer.from(bytes).toString('base64') }
  }
  throw new AttachmentError('failed')
}

export class AttachmentCache {
  private items = new Map<string, AttachmentData>()
  private bytes = 0

  get(key: string): AttachmentData | undefined {
    const hit = this.items.get(key)
    if (hit) {
      this.items.delete(key)
      this.items.set(key, hit)
    }
    return hit
  }

  set(key: string, value: AttachmentData): void {
    if (value.data.length > CACHE_BYTES) return
    const old = this.items.get(key)
    if (old) this.bytes -= old.data.length
    this.items.delete(key)
    this.items.set(key, value)
    this.bytes += value.data.length
    for (const [k, v] of this.items) {
      if (this.items.size <= CACHE_ITEMS && this.bytes <= CACHE_BYTES) break
      this.items.delete(k)
      this.bytes -= v.data.length
    }
  }

  get size(): number {
    return this.items.size
  }
}
