import fs from 'node:fs'
import path from 'node:path'
import { IDLE_LIVE, validateCommand, isErr, type Op, type Snapshot, type ToData, type ToRenderer, type VoiceModel } from '../shared/contract'
import { areas } from './areas'
import { FakeSource } from './fake/FakeSource'
import { readOnlyError } from './readonly'
import { diff } from './snapshot'
import { transcribe } from './voice'
import { FakeVoiceModels, VoiceModels, type VoiceModelApi } from './voice-model'
import { SourceError, type Source } from './source'
import { makeHost } from './squad/host'
import { SquadSource } from './squad/SquadSource'
import { team } from './areas/team/service'
import { fakeAttachment } from './fake/attachment'

interface Port {
  postMessage(m: ToRenderer): void
  on(ev: 'message', cb: (e: { data: ToData }) => void): void
  start(): void
}

const parent = (process as unknown as { parentPort: { on(ev: 'message', cb: (e: { data: any; ports: Port[] }) => void): void; postMessage(m: unknown): void } }).parentPort
const userData = process.env.FLAGSHIP_USER_DATA ?? ''
const cacheFile = userData ? path.join(userData, 'last-snapshot.json') : ''

const root = path.resolve(__dirname, '..', '..')
const bridge = makeHost((m) => parent.postMessage(m))
const source: Source =
  process.env.FLAGSHIP_SOURCE === 'squad'
    ? new SquadSource(areas, { host: bridge.host, userData })
    : new FakeSource({
        fixtures: process.env.FLAGSHIP_FIXTURES ?? path.join(root, 'fixtures', 'squad-root'),
        scenarios: path.join(root, 'fixtures', 'scenarios'),
        scenario: process.env.FLAGSHIP_SCENARIO || undefined,
        areas,
      })

let cached: Snapshot | null = null
try {
  if (cacheFile) cached = { ...JSON.parse(fs.readFileSync(cacheFile, 'utf8')), mrs: {}, jira: {} }
} catch {
  cached = null
}

const ports = new Set<Port>()
let ready = false
let rev = 0
let queue: Op[] = []
let timer: NodeJS.Timeout | undefined
let sentCached: Snapshot | null = null

const voiceOp = (state: VoiceModel): Op => ({ p: ['settings', 'voice'], v: state })
const voice: VoiceModelApi =
  process.env.FLAGSHIP_SOURCE === 'squad'
    ? new VoiceModels({ userData, publish: (state) => emit([voiceOp(state)]) })
    : new FakeVoiceModels((state) => emit([voiceOp(state)]))
const toAll = (m: ToRenderer) => ports.forEach((p) => p.postMessage(m))

function flush(): void {
  clearTimeout(timer)
  timer = undefined
  if (!queue.length) return
  const ops = queue
  queue = []
  toAll({ t: 'patch', patch: { rev: ++rev, ops } })
}

function emit(ops: Op[]): void {
  if (!ready) return
  const settings = ops.find((o) => o.p.length === 1 && o.p[0] === 'settings')
  if (settings) settings.v = { ...(settings.v as object), voice: voice.state() }
  queue.push(...ops)
  timer ??= setTimeout(flush, 16)
}

const full = (): Snapshot => {
  const snap = source.snapshot()
  return { ...snap, settings: { ...snap.settings, voice: voice.state() }, rev }
}

function hello(port: Port): void {
  voice.refresh()
  if (ready) port.postMessage({ t: 'snapshot', snap: full(), cached: false })
  else if (cached) {
    sentCached = cached
    port.postMessage({ t: 'snapshot', snap: cached, cached: true })
  }
}

async function handle(port: Port, m: ToData): Promise<void> {
  if (m.t === 'hello') return hello(port)
  if (m.t !== 'cmd') return
  const cmd = validateCommand(m.cmd)
  if (isErr(cmd)) return port.postMessage({ t: 'result', id: m.id, ok: false, error: cmd })
  const blocked = readOnlyError(cmd, process.env.FLAGSHIP_READONLY === '1')
  if (blocked) return port.postMessage({ t: 'result', id: m.id, ok: false, error: blocked })
  try {
    if (cmd.name === 'voice.transcribe') {
      const text = await transcribe(cmd.args.pcm, Number(cmd.args.rate), userData, source.snapshot().settings.voiceLanguage)
      return port.postMessage({ t: 'result', id: m.id, ok: true, data: { text } })
    }
    if (cmd.name === 'lead.live') {
      const p = String(cmd.args.project)
      const data = source instanceof SquadSource ? await source.liveTurn(p) : source instanceof FakeSource ? source.liveTurn(p) : IDLE_LIVE
      return port.postMessage({ t: 'result', id: m.id, ok: true, data })
    }
    if (cmd.name === 'lead.interrupt') {
      if (source instanceof SquadSource) source.interruptLead(String(cmd.args.project))
      return port.postMessage({ t: 'result', id: m.id, ok: true })
    }
    if (cmd.name === 'attachment.preview') {
      if (!(source instanceof SquadSource)) return port.postMessage({ t: 'result', id: m.id, ok: false, error: { code: 'not-found', message: 'no preview' } })
      return port.postMessage({ t: 'result', id: m.id, ok: true, data: source.preview(String(cmd.args.path)) })
    }
    if (cmd.name === 'jira.attachment') {
      const id = String(cmd.args.id)
      const thumb = cmd.args.thumb === true
      const data = process.env.FLAGSHIP_SOURCE === 'squad' ? await team.attachment(id, thumb) : fakeAttachment(path.join(root, 'fixtures', 'jira-media'), id)
      return port.postMessage({ t: 'result', id: m.id, ok: true, data })
    }
    if (cmd.name === 'voice.download' || cmd.name === 'voice.cancelDownload' || cmd.name === 'voice.removeModel') {
      if (cmd.name === 'voice.download') await voice.download()
      else if (cmd.name === 'voice.cancelDownload') voice.cancel()
      else await voice.remove()
      flush()
      return port.postMessage({ t: 'result', id: m.id, ok: true })
    }
    if (cmd.name === 'test.setScenario') voice.scenario?.(String(cmd.args.name))
    await source.run(cmd)
    flush()
    port.postMessage({ t: 'result', id: m.id, ok: true })
  } catch (e) {
    flush()
    const error = e instanceof SourceError ? e.error : { code: 'failed' as const, message: e instanceof Error ? e.message : String(e) }
    port.postMessage({ t: 'result', id: m.id, ok: false, error })
  }
}

parent.on('message', (e) => {
  const d = e.data
  if (d?.type === 'port' && e.ports[0]) {
    const port = e.ports[0]
    ports.add(port)
    port.on('message', (ev) => void handle(port, ev.data))
    port.start()
  } else if (d?.type === 'open-file-done') bridge.receive(d)
  else if (d?.type === 'quit') {
    try {
      if (cacheFile && ready) {
        fs.mkdirSync(userData, { recursive: true })
        fs.writeFileSync(cacheFile, JSON.stringify(source.snapshot()))
      }
    } catch {
      parent.postMessage({ type: 'quit-ack' })
    }
    source.stop()
    parent.postMessage({ type: 'quit-ack' })
  }
})

source
  .start(emit)
  .then((snap) => {
    ready = true
    if (sentCached) {
      const ops = diff(sentCached, snap)
      sentCached = null
      if (ops.length) toAll({ t: 'patch', patch: { rev: ++rev, ops } })
      else toAll({ t: 'patch', patch: { rev: ++rev, ops: [] } })
      emit([voiceOp(voice.state())])
    } else ports.forEach((p) => p.postMessage({ t: 'snapshot', snap: full(), cached: false }))
  })
  .catch((e) => {
    parent.postMessage({ type: 'fatal', message: e instanceof Error ? e.message : String(e) })
  })
