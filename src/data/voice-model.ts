import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { VoiceModel } from '../shared/contract'
import { fail } from './source'
import { MODEL_FILE, resolveVoiceFiles } from './voice'

export const MODEL_URL =
  'https://huggingface.co/handy-computer/nemotron-labs-unified-asr-0.6b-gguf/resolve/b4e9896606dea32ab54d35ad8751e54864fb1af2/nemotron-labs-unified-asr-0.6b-Q8_0.gguf'
export const MODEL_SHA256 = '53af479a0b724cf53a4c60931bac1808f5cee6d3c0fe52bbd29a310ad8fd662c'
export const MODEL_BYTES = 740361088
export const SPARE_BYTES = 200_000_000
export const STALL_MS = 30_000
export const PROGRESS_GAP_MS = 250
const MAX_REDIRECTS = 5

export const DAMAGED_TEXT = 'The download was damaged, try again'
export const NETWORK_TEXT = 'The download stopped, check the network'
const megabytes = (n: number): number => Math.ceil(n / 1e6)

export type DownloadFailure = 'damaged' | 'network' | 'cancelled' | 'disk'

export class DownloadError extends Error {
  constructor(public kind: DownloadFailure, message: string) {
    super(message)
  }
}

export interface DownloadOptions {
  url: string
  sha256: string
  dest: string
  expectedBytes: number
  signal: AbortSignal
  onProgress(bytes: number, total: number): void
  fetchImpl?: typeof fetch
  allowHttp?: boolean
  stallMs?: number
  progressGapMs?: number
  now?: () => number
  freeBytes?: (dir: string) => Promise<number>
  spareBytes?: number
}

const partOf = (dest: string): string => `${dest}.part`

export async function sizeOf(file: string): Promise<number> {
  try {
    return (await fs.promises.stat(file)).size
  } catch {
    return 0
  }
}

async function diskFree(dir: string): Promise<number> {
  const s = await fs.promises.statfs(dir)
  return Number(s.bavail) * Number(s.bsize)
}

export async function checkSpace(o: Pick<DownloadOptions, 'dest' | 'expectedBytes' | 'freeBytes' | 'spareBytes'>): Promise<void> {
  const dir = path.dirname(o.dest)
  await fs.promises.mkdir(dir, { recursive: true })
  const have = await sizeOf(partOf(o.dest))
  const need = Math.max(0, o.expectedBytes - have) + (o.spareBytes ?? SPARE_BYTES)
  const free = await (o.freeBytes ?? diskFree)(dir)
  if (free < need) throw new DownloadError('disk', `Not enough free disk space. Free up ${megabytes(need)} MB and try again.`)
}

async function hashFile(file: string, into: ReturnType<typeof createHash>, signal: AbortSignal): Promise<void> {
  for await (const chunk of fs.createReadStream(file)) {
    if (signal.aborted) throw new DownloadError('cancelled', 'cancelled')
    into.update(chunk as Buffer)
  }
}

async function writeAll(fh: fs.promises.FileHandle, data: Uint8Array): Promise<void> {
  let at = 0
  while (at < data.length) at += (await fh.write(data, at, data.length - at, null)).bytesWritten
}

async function open(o: DownloadOptions, from: number, signal: AbortSignal): Promise<Response> {
  const get = o.fetchImpl ?? globalThis.fetch
  let url = o.url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (new URL(url).protocol !== 'https:' && !o.allowHttp) throw new DownloadError('network', NETWORK_TEXT)
    const res = await get(url, { headers: from > 0 ? { Range: `bytes=${from}-` } : {}, redirect: 'manual', signal })
    const next = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel().catch(() => undefined)
      url = new URL(next, url).href
      continue
    }
    return res
  }
  throw new DownloadError('network', NETWORK_TEXT)
}

export async function downloadFile(o: DownloadOptions): Promise<void> {
  const part = partOf(o.dest)
  const stallMs = o.stallMs ?? STALL_MS
  const gap = o.progressGapMs ?? PROGRESS_GAP_MS
  const now = o.now ?? Date.now
  await checkSpace(o)
  const ctrl = new AbortController()
  const stop = () => ctrl.abort()
  o.signal.addEventListener('abort', stop)
  let stalled = false
  try {
    let have = await sizeOf(part)
    const hash = createHash('sha256')
    if (have > 0) await hashFile(part, hash, o.signal)
    let res: Response
    try {
      res = await open(o, have, ctrl.signal)
    } catch (e) {
      throw failure(e, o.signal)
    }
    let total = o.expectedBytes
    let complete = false
    if (res.status === 416 && have > 0) {
      complete = true
      total = have
    } else if (res.status === 206) {
      const range = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers.get('content-range') ?? '')
      if (!range || Number(range[1]) !== have) throw new DownloadError('network', NETWORK_TEXT)
      if (range[2] !== '*') total = Number(range[2])
    } else if (res.status === 200) {
      have = 0
      const length = Number(res.headers.get('content-length'))
      if (length > 0) total = length
    } else throw new DownloadError('network', NETWORK_TEXT)
    const fresh = res.status === 200
    const digest = fresh ? createHash('sha256') : hash
    if (!complete) {
      const fh = await fs.promises.open(part, fresh ? 'w' : 'a')
      let last = -Infinity
      const report = (force: boolean) => {
        const t = now()
        if (!force && t - last < gap) return
        last = t
        o.onProgress(have, total)
      }
      try {
        report(true)
        const reader = res.body!.getReader()
        for (;;) {
          let timer: NodeJS.Timeout | undefined
          const idle = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              stalled = true
              ctrl.abort()
              reject(new DownloadError('network', NETWORK_TEXT))
            }, stallMs)
          })
          let step: ReadableStreamReadResult<Uint8Array>
          try {
            step = await Promise.race([reader.read(), idle])
          } catch (e) {
            throw stalled ? new DownloadError('network', NETWORK_TEXT) : failure(e, o.signal)
          } finally {
            clearTimeout(timer)
          }
          if (step.done) break
          if (o.signal.aborted) throw new DownloadError('cancelled', 'cancelled')
          await writeAll(fh, step.value)
          digest.update(step.value)
          have += step.value.length
          report(false)
        }
        report(true)
      } finally {
        await fh.close()
      }
      if (have !== total) throw new DownloadError('network', NETWORK_TEXT)
    }
    if (digest.digest('hex') !== o.sha256) {
      await fs.promises.rm(part, { force: true })
      throw new DownloadError('damaged', DAMAGED_TEXT)
    }
    await fs.promises.rename(part, o.dest)
  } finally {
    o.signal.removeEventListener('abort', stop)
  }
}

function failure(e: unknown, signal: AbortSignal): DownloadError {
  if (e instanceof DownloadError) return e
  return signal.aborted ? new DownloadError('cancelled', 'cancelled') : new DownloadError('network', NETWORK_TEXT)
}

export interface VoiceModelApi {
  state(): VoiceModel
  refresh(): void
  download(): Promise<void>
  cancel(): void
  remove(): Promise<void>
  scenario?(name: string): void
}

export interface VoiceModelOptions {
  userData: string
  publish(state: VoiceModel): void
  env?: NodeJS.ProcessEnv
  resources?: string
  home?: string
  url?: string
  sha256?: string
  expectedBytes?: number
  allowHttp?: boolean
  stallMs?: number
  now?: () => number
  freeBytes?: (dir: string) => Promise<number>
  fetchImpl?: typeof fetch
}

export class VoiceModels implements VoiceModelApi {
  private current: VoiceModel
  private ctrl: AbortController | null = null
  private run: Promise<void> = Promise.resolve()
  private dest: string

  constructor(private o: VoiceModelOptions) {
    this.dest = path.join(o.userData, 'models', MODEL_FILE)
    this.current = this.read()
  }

  private env = (): NodeJS.ProcessEnv => this.o.env ?? process.env

  private files() {
    return resolveVoiceFiles(this.o.userData, this.env(), this.o.resources, this.o.home)
  }

  private read(error?: string): VoiceModel {
    const files = this.files()
    const helper = files.binary ? {} : { helperMissing: true }
    if (files.model) {
      let size = 0
      try {
        size = fs.statSync(files.model).size
      } catch {
        size = 0
      }
      return { state: 'ready', source: files.modelSource ?? 'none', bytes: size, total: size, ...helper }
    }
    let part = 0
    try {
      part = fs.statSync(`${this.dest}.part`).size
    } catch {
      part = 0
    }
    return { state: error ? 'failed' : 'missing', source: 'none', bytes: part, total: this.o.expectedBytes ?? MODEL_BYTES, ...(error ? { error } : {}), ...helper }
  }

  state(): VoiceModel {
    return this.current
  }

  idle(): Promise<void> {
    return this.run
  }

  refresh(): void {
    if (this.ctrl) return
    this.set(this.read())
  }

  private set(next: VoiceModel): void {
    this.current = next
    this.o.publish(next)
  }

  async download(): Promise<void> {
    if (this.ctrl) return fail('failed', 'A download is already running', 'voice.download')
    if (this.files().model) return fail('failed', 'The speech model is already on this Mac', 'voice.download')
    const options = {
      dest: this.dest,
      expectedBytes: this.o.expectedBytes ?? MODEL_BYTES,
      freeBytes: this.o.freeBytes,
    }
    try {
      await checkSpace(options)
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e)
      this.set(this.read(text))
      return fail('failed', text, 'voice.download')
    }
    const ctrl = new AbortController()
    this.ctrl = ctrl
    const helper = this.files().binary ? {} : { helperMissing: true }
    const total = options.expectedBytes
    this.set({ state: 'downloading', source: 'none', bytes: 0, total, ...helper })
    this.run = downloadFile({
      ...options,
      url: this.o.url ?? MODEL_URL,
      sha256: this.o.sha256 ?? MODEL_SHA256,
      signal: ctrl.signal,
      fetchImpl: this.o.fetchImpl,
      allowHttp: this.o.allowHttp,
      stallMs: this.o.stallMs,
      now: this.o.now,
      onProgress: (bytes, size) => this.set({ state: 'downloading', source: 'none', bytes, total: size, ...helper }),
    }).then(
      () => {
        this.ctrl = null
        this.set(this.read())
      },
      (e: unknown) => {
        this.ctrl = null
        const kind = e instanceof DownloadError ? e.kind : 'network'
        this.set(kind === 'cancelled' ? this.read() : this.read(e instanceof DownloadError ? e.message : NETWORK_TEXT))
      },
    )
  }

  cancel(): void {
    this.ctrl?.abort()
  }

  async remove(): Promise<void> {
    if (this.ctrl) return fail('failed', 'Wait for the download to stop first', 'voice.removeModel')
    if (this.files().modelSource !== 'flagship') return fail('failed', 'Flagship has no copy of the speech model to remove', 'voice.removeModel')
    await fs.promises.rm(this.dest, { force: true })
    this.set(this.read())
  }
}

const SIMULATED: Record<string, Partial<VoiceModel>> = {
  'rest-voice-ready': { state: 'ready', source: 'cue', bytes: MODEL_BYTES, total: MODEL_BYTES },
  'rest-voice-own': { state: 'ready', source: 'flagship', bytes: MODEL_BYTES, total: MODEL_BYTES },
  'rest-voice-part': { bytes: 312_000_000 },
  'rest-voice-failed': { state: 'failed', error: NETWORK_TEXT, bytes: 312_000_000 },
  'rest-voice-nohelper': { helperMissing: true },
}

export class FakeVoiceModels implements VoiceModelApi {
  private current: VoiceModel
  private timer?: NodeJS.Timeout
  private stepMs = 250

  constructor(private publish: (state: VoiceModel) => void) {
    this.current = this.initial('')
  }

  private initial(name: string): VoiceModel {
    return { state: 'missing', source: 'none', bytes: 0, total: MODEL_BYTES, ...SIMULATED[name] }
  }

  scenario(name: string): void {
    clearInterval(this.timer)
    this.stepMs = name === 'rest-voice-quick' ? 30 : 250
    this.set(this.initial(name))
  }

  state(): VoiceModel {
    return this.current
  }

  refresh(): void {}

  private set(next: VoiceModel): void {
    this.current = next
    this.publish(next)
  }

  async download(): Promise<void> {
    if (this.current.state === 'downloading') return fail('failed', 'A download is already running', 'voice.download')
    if (this.current.state === 'ready') return fail('failed', 'The speech model is already on this Mac', 'voice.download')
    const step = MODEL_BYTES / 4
    this.set({ state: 'downloading', source: 'none', bytes: this.current.bytes, total: MODEL_BYTES })
    this.timer = setInterval(() => {
      const bytes = Math.min(MODEL_BYTES, this.current.bytes + step)
      if (bytes >= MODEL_BYTES) {
        clearInterval(this.timer)
        this.set({ state: 'ready', source: 'flagship', bytes, total: MODEL_BYTES })
      } else this.set({ ...this.current, bytes })
    }, this.stepMs)
  }

  cancel(): void {
    if (this.current.state !== 'downloading') return
    clearInterval(this.timer)
    this.set({ state: 'missing', source: 'none', bytes: this.current.bytes, total: MODEL_BYTES })
  }

  async remove(): Promise<void> {
    if (this.current.state !== 'ready' || this.current.source !== 'flagship') return fail('failed', 'Flagship has no copy of the speech model to remove', 'voice.removeModel')
    this.set({ state: 'missing', source: 'none', bytes: 0, total: MODEL_BYTES })
  }
}
