import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { readOnlyError } from '../../src/data/readonly'
import { MODEL_FILE, spokenLanguage } from '../../src/data/voice'
import {
  DAMAGED_TEXT,
  DownloadError,
  downloadFile,
  FakeVoiceModels,
  MODEL_BYTES,
  MODEL_SHA256,
  MODEL_URL,
  NETWORK_TEXT,
  VoiceModels,
} from '../../src/data/voice-model'
import { validateCommand, type Command, type VoiceModel } from '../../src/shared/contract'

const BODY = randomBytes(400_000)
const SHA = createHash('sha256').update(BODY).digest('hex')
const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-voice-test-'))

interface Behaviour {
  body?: Buffer
  stallAfter?: number
  dropAfter?: number
  slow?: boolean
  redirect?: boolean
}

async function serve(b: Behaviour = {}) {
  const seen: { range?: string; url?: string }[] = []
  const server = http.createServer((req, res) => {
    seen.push({ range: req.headers.range, url: req.url })
    if (b.redirect && req.url === '/start') {
      res.writeHead(302, { location: '/final' })
      return res.end()
    }
    const body = b.body ?? BODY
    const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
    const from = m ? Number(m[1]) : 0
    if (from >= body.length) {
      res.writeHead(416)
      return res.end()
    }
    const slice = body.subarray(from)
    res.writeHead(m ? 206 : 200, { 'content-length': slice.length, ...(m ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    let at = 0
    const tick = () => {
      if (res.destroyed) return
      if (b.dropAfter !== undefined && at >= b.dropAfter) return void res.destroy()
      if (b.stallAfter !== undefined && at >= b.stallAfter) return
      if (at >= slice.length) return void res.end()
      const end = Math.min(slice.length, at + 20_000)
      res.write(slice.subarray(at, end))
      at = end
      setTimeout(tick, b.slow ? 40 : 0)
    }
    tick()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return { seen, url: (p = '/model') => `http://127.0.0.1:${port}${p}`, close: () => server.closeAllConnections() ?? server.close() }
}

const plenty = async () => 1e12

const options = (dir: string, url: string, extra: Partial<Parameters<typeof downloadFile>[0]> = {}) => ({
  url,
  sha256: SHA,
  dest: path.join(dir, 'models', MODEL_FILE),
  expectedBytes: BODY.length,
  signal: new AbortController().signal,
  onProgress: () => {},
  allowHttp: true,
  freeBytes: plenty,
  ...extra,
})

const failureOf = async (run: Promise<unknown>): Promise<DownloadError> => {
  try {
    await run
  } catch (e) {
    return e as DownloadError
  }
  throw new Error('expected a failure')
}

test('the model address and hash are the pinned ones', () => {
  assert.equal(
    MODEL_URL,
    'https://huggingface.co/handy-computer/nemotron-labs-unified-asr-0.6b-gguf/resolve/b4e9896606dea32ab54d35ad8751e54864fb1af2/nemotron-labs-unified-asr-0.6b-Q8_0.gguf',
  )
  assert.equal(MODEL_SHA256, '53af479a0b724cf53a4c60931bac1808f5cee6d3c0fe52bbd29a310ad8fd662c')
  assert.equal(MODEL_BYTES, 740361088)
})

test('download: streams to a .part, checks the hash, then moves it into place', async () => {
  const dir = tmp()
  const s = await serve()
  const o = options(dir, s.url())
  const seen: [number, number][] = []
  await downloadFile({ ...o, onProgress: (b, t) => void seen.push([b, t]) })
  s.close()
  assert.ok(fs.readFileSync(o.dest).equals(BODY))
  assert.equal(fs.existsSync(`${o.dest}.part`), false)
  assert.equal(s.seen[0].range, undefined)
  assert.deepEqual(seen[seen.length - 1], [BODY.length, BODY.length])
})

test('download: resumes from a .part with a Range request', async () => {
  const dir = tmp()
  const s = await serve()
  const o = options(dir, s.url())
  fs.mkdirSync(path.dirname(o.dest), { recursive: true })
  fs.writeFileSync(`${o.dest}.part`, BODY.subarray(0, 123_456))
  const first: number[] = []
  await downloadFile({ ...o, onProgress: (b) => void first.push(b) })
  s.close()
  assert.equal(s.seen[0].range, 'bytes=123456-')
  assert.equal(first[0], 123_456)
  assert.ok(fs.readFileSync(o.dest).equals(BODY))
})

test('download: a server that ignores Range restarts from zero', async () => {
  const dir = tmp()
  const o = options(dir, 'http://x.test/m')
  fs.mkdirSync(path.dirname(o.dest), { recursive: true })
  fs.writeFileSync(`${o.dest}.part`, Buffer.from('stale bytes that are not the model'))
  const fetchImpl = (async () => new Response(BODY, { status: 200, headers: { 'content-length': String(BODY.length) } })) as unknown as typeof fetch
  await downloadFile({ ...o, fetchImpl })
  assert.ok(fs.readFileSync(o.dest).equals(BODY))
})

test('download: a part that is already complete is checked and moved without a new body', async () => {
  const dir = tmp()
  const s = await serve()
  const o = options(dir, s.url())
  fs.mkdirSync(path.dirname(o.dest), { recursive: true })
  fs.writeFileSync(`${o.dest}.part`, BODY)
  await downloadFile(o)
  s.close()
  assert.ok(fs.readFileSync(o.dest).equals(BODY))
})

test('download: a wrong hash deletes the .part and never creates the model', async () => {
  const dir = tmp()
  const bad = Buffer.from(BODY)
  bad[1000] ^= 0xff
  const s = await serve({ body: bad })
  const o = options(dir, s.url())
  const e = await failureOf(downloadFile(o))
  s.close()
  assert.equal(e.kind, 'damaged')
  assert.equal(e.message, DAMAGED_TEXT)
  assert.equal(fs.existsSync(o.dest), false)
  assert.equal(fs.existsSync(`${o.dest}.part`), false)
})

test('download: a stall of no bytes keeps the .part, then a second try resumes', async () => {
  const dir = tmp()
  const stuck = await serve({ stallAfter: 100_000 })
  const o = options(dir, stuck.url(), { stallMs: 250 })
  const e = await failureOf(downloadFile(o))
  stuck.close()
  assert.equal(e.kind, 'network')
  assert.equal(e.message, NETWORK_TEXT)
  const kept = fs.statSync(`${o.dest}.part`).size
  assert.ok(kept >= 100_000 && kept < BODY.length)
  const fine = await serve()
  await downloadFile(options(dir, fine.url()))
  fine.close()
  assert.equal(fine.seen[0].range, `bytes=${kept}-`)
  assert.ok(fs.readFileSync(o.dest).equals(BODY))
})

test('download: a dropped connection is a network failure that keeps the .part', async () => {
  const dir = tmp()
  const s = await serve({ dropAfter: 60_000 })
  const o = options(dir, s.url())
  const e = await failureOf(downloadFile(o))
  s.close()
  assert.equal(e.kind, 'network')
  assert.equal(e.message, NETWORK_TEXT)
  assert.ok(fs.statSync(`${o.dest}.part`).size > 0)
  assert.equal(fs.existsSync(o.dest), false)
})

test('download: no network at all is a network failure', async () => {
  const dir = tmp()
  const s = await serve()
  const url = s.url()
  s.close()
  await new Promise((r) => setTimeout(r, 20))
  const e = await failureOf(downloadFile(options(dir, url)))
  assert.equal(e.kind, 'network')
})

test('download: cancel stops at once and keeps the .part', async () => {
  const dir = tmp()
  const s = await serve({ slow: true })
  const ctrl = new AbortController()
  const o = options(dir, s.url(), { signal: ctrl.signal, onProgress: (b) => b > 30_000 && ctrl.abort() })
  const e = await failureOf(downloadFile(o))
  s.close()
  assert.equal(e.kind, 'cancelled')
  const kept = fs.statSync(`${o.dest}.part`).size
  assert.ok(kept > 0 && kept < BODY.length)
  assert.equal(fs.existsSync(o.dest), false)
})

test('download: not enough free disk refuses before any request', async () => {
  const dir = tmp()
  const s = await serve()
  const o = options(dir, s.url(), { freeBytes: async () => BODY.length + 199_000_000 })
  const e = await failureOf(downloadFile(o))
  assert.equal(s.seen.length, 0)
  s.close()
  assert.equal(e.kind, 'disk')
  assert.match(e.message, /^Not enough free disk space\. Free up \d+ MB and try again\.$/)
  const exact = await serve()
  await downloadFile(options(dir, exact.url(), { freeBytes: async () => BODY.length + 200_000_000 }))
  exact.close()
  assert.ok(fs.existsSync(o.dest))
})

test('download: space needed counts only what the .part still lacks', async () => {
  const dir = tmp()
  const s = await serve()
  const o = options(dir, s.url(), { freeBytes: async () => 100_000 + 200_000_000 })
  fs.mkdirSync(path.dirname(o.dest), { recursive: true })
  fs.writeFileSync(`${o.dest}.part`, BODY.subarray(0, 300_000))
  await downloadFile(o)
  s.close()
  assert.ok(fs.existsSync(o.dest))
})

test('download: progress is reported at most 4 times a second', async () => {
  const dir = tmp()
  const s = await serve()
  let clock = 0
  const calls: number[] = []
  await downloadFile(options(dir, s.url(), { now: () => (clock += 10), onProgress: (b) => void calls.push(b) }))
  s.close()
  const spanMs = clock
  assert.ok(calls.length >= 2)
  assert.ok(calls.length <= Math.floor(spanMs / 250) + 3, `${calls.length} calls in ${spanMs} ms`)
})

test('download: redirects are followed only over https', async () => {
  const dir = tmp()
  const hops: string[] = []
  const fetchImpl = (async (url: string) => {
    hops.push(url)
    if (url === 'https://a.test/m') return new Response(null, { status: 302, headers: { location: 'https://cdn.test/blob' } })
    return new Response(BODY, { status: 200, headers: { 'content-length': String(BODY.length) } })
  }) as unknown as typeof fetch
  const o = options(dir, 'https://a.test/m', { fetchImpl, allowHttp: false })
  await downloadFile(o)
  assert.deepEqual(hops, ['https://a.test/m', 'https://cdn.test/blob'])
  fs.rmSync(o.dest)
  const downgrade = (async (url: string) => {
    hops.push(url)
    return new Response(null, { status: 302, headers: { location: 'http://evil.test/blob' } })
  }) as unknown as typeof fetch
  hops.length = 0
  const e = await failureOf(downloadFile({ ...o, fetchImpl: downgrade }))
  assert.equal(e.kind, 'network')
  assert.deepEqual(hops, ['https://a.test/m'])
  const plain = await failureOf(downloadFile({ ...o, url: 'http://a.test/m', fetchImpl: downgrade }))
  assert.equal(plain.kind, 'network')
  assert.deepEqual(hops, ['https://a.test/m'])
})

test('download: a redirect on the same server is followed when plain http is allowed', async () => {
  const dir = tmp()
  const s = await serve({ redirect: true })
  const o = options(dir, s.url('/start'))
  await downloadFile(o)
  s.close()
  assert.deepEqual(s.seen.map((x) => x.url), ['/start', '/final'])
  assert.ok(fs.readFileSync(o.dest).equals(BODY))
})

const managerIn = (dir: string, home: string, extra: Partial<ConstructorParameters<typeof VoiceModels>[0]> = {}) => {
  const states: VoiceModel[] = []
  const m = new VoiceModels({
    userData: dir,
    home,
    env: {},
    resources: path.join(dir, 'none'),
    publish: (s) => void states.push(s),
    sha256: SHA,
    expectedBytes: BODY.length,
    allowHttp: true,
    freeBytes: plenty,
    ...extra,
  })
  return { m, states }
}

test('manager: missing, then downloading with progress, then ready in Flagship', async () => {
  const dir = tmp()
  const s = await serve()
  const { m, states } = managerIn(dir, tmp(), { url: s.url() })
  assert.deepEqual({ ...m.state(), helperMissing: undefined }, { state: 'missing', source: 'none', bytes: 0, total: BODY.length, helperMissing: undefined })
  await m.download()
  assert.equal(m.state().state, 'downloading')
  await m.idle()
  s.close()
  assert.equal(m.state().state, 'ready')
  assert.equal(m.state().source, 'flagship')
  assert.equal(m.state().bytes, BODY.length)
  assert.ok(states.some((x) => x.state === 'downloading'))
  assert.ok(fs.existsSync(path.join(dir, 'models', MODEL_FILE)))
})

test('manager: one download at a time, and none when a model exists', async () => {
  const dir = tmp()
  const s = await serve({ slow: true })
  const { m } = managerIn(dir, tmp(), { url: s.url() })
  await m.download()
  await assert.rejects(m.download(), /already running/)
  m.cancel()
  await m.idle()
  s.close()
  const home = tmp()
  const cue = path.join(home, 'Library', 'Application Support', 'Cue', 'models')
  fs.mkdirSync(cue, { recursive: true })
  fs.writeFileSync(path.join(cue, MODEL_FILE), 'cue copy')
  await assert.rejects(managerIn(tmp(), home).m.download(), /already on this Mac/)
})

test('manager: cancel keeps the .part and the state offers a resume; a restart sees the same', async () => {
  const dir = tmp()
  const s = await serve({ slow: true })
  const { m } = managerIn(dir, tmp(), { url: s.url() })
  await m.download()
  await new Promise((r) => setTimeout(r, 150))
  m.cancel()
  await m.idle()
  s.close()
  const part = path.join(dir, 'models', `${MODEL_FILE}.part`)
  assert.ok(fs.statSync(part).size > 0)
  assert.equal(m.state().state, 'missing')
  assert.equal(m.state().bytes, fs.statSync(part).size)
  const again = managerIn(dir, tmp())
  assert.equal(again.m.state().state, 'missing')
  assert.equal(again.m.state().bytes, fs.statSync(part).size)
})

test('manager: a damaged file shows the damaged text and leaves nothing behind', async () => {
  const dir = tmp()
  const bad = Buffer.from(BODY)
  bad[5] ^= 1
  const s = await serve({ body: bad })
  const { m } = managerIn(dir, tmp(), { url: s.url() })
  await m.download()
  await m.idle()
  s.close()
  assert.equal(m.state().state, 'failed')
  assert.equal(m.state().error, DAMAGED_TEXT)
  assert.equal(m.state().bytes, 0)
})

test('manager: a stall shows the network text and keeps the bytes', async () => {
  const dir = tmp()
  const s = await serve({ stallAfter: 80_000 })
  const { m } = managerIn(dir, tmp(), { url: s.url(), stallMs: 200 })
  await m.download()
  await m.idle()
  s.close()
  assert.equal(m.state().state, 'failed')
  assert.equal(m.state().error, NETWORK_TEXT)
  assert.ok(m.state().bytes >= 80_000)
})

test('manager: too little disk refuses with a plain sentence and sends nothing', async () => {
  const dir = tmp()
  const s = await serve()
  const { m } = managerIn(dir, tmp(), { url: s.url(), freeBytes: async () => 1000 })
  await assert.rejects(m.download(), /Not enough free disk space/)
  assert.equal(s.seen.length, 0)
  s.close()
  assert.equal(m.state().state, 'failed')
  assert.match(m.state().error ?? '', /^Not enough free disk space/)
})

test('manager: progress is published at most 4 times a second', async () => {
  const dir = tmp()
  const s = await serve({ slow: true })
  const { m, states } = managerIn(dir, tmp(), { url: s.url() })
  const started = Date.now()
  await m.download()
  await m.idle()
  s.close()
  const seconds = (Date.now() - started) / 1000
  const downloading = states.filter((x) => x.state === 'downloading').length
  assert.ok(downloading <= Math.ceil(seconds * 4) + 3, `${downloading} progress states in ${seconds}s`)
})

test('remove deletes only the Flagship copy and never Cue or the env path', async () => {
  const dir = tmp()
  const home = tmp()
  const cueDir = path.join(home, 'Library', 'Application Support', 'Cue', 'models')
  fs.mkdirSync(cueDir, { recursive: true })
  const cueFile = path.join(cueDir, MODEL_FILE)
  fs.writeFileSync(cueFile, 'cue copy')
  const own = path.join(dir, 'models', MODEL_FILE)
  fs.mkdirSync(path.dirname(own), { recursive: true })
  fs.writeFileSync(own, 'own copy')
  const envFile = path.join(tmp(), 'custom.gguf')
  fs.writeFileSync(envFile, 'env copy')

  const withEnv = managerIn(dir, home, { env: { FLAGSHIP_ASR_MODEL: envFile } })
  assert.equal(withEnv.m.state().source, 'env')
  await assert.rejects(withEnv.m.remove(), /no copy/)
  assert.ok(fs.existsSync(own) && fs.existsSync(envFile) && fs.existsSync(cueFile))

  const plain = managerIn(dir, home)
  assert.equal(plain.m.state().source, 'flagship')
  await plain.m.remove()
  assert.equal(fs.existsSync(own), false)
  assert.ok(fs.existsSync(cueFile) && fs.existsSync(envFile))
  assert.equal(plain.m.state().source, 'cue')
  await assert.rejects(plain.m.remove(), /no copy/)
  assert.equal(fs.readFileSync(cueFile, 'utf8'), 'cue copy')
  assert.equal(fs.readFileSync(envFile, 'utf8'), 'env copy')
})

test('the ready state reports where the model was found and its size', () => {
  const dir = tmp()
  const own = path.join(dir, 'models', MODEL_FILE)
  fs.mkdirSync(path.dirname(own), { recursive: true })
  fs.writeFileSync(own, Buffer.alloc(1234))
  const { m } = managerIn(dir, tmp())
  assert.deepEqual({ ...m.state(), helperMissing: undefined }, { state: 'ready', source: 'flagship', bytes: 1234, total: 1234, helperMissing: undefined })
})

test('voice commands are refused in read-only mode', () => {
  for (const name of ['voice.download', 'voice.cancelDownload', 'voice.removeModel', 'project.setVisible']) {
    const e = readOnlyError({ name, args: {} } as unknown as Command, true)
    assert.equal(e?.code, 'read-only', name)
    assert.equal(e?.command, name)
    assert.equal(readOnlyError({ name, args: {} } as unknown as Command, false), null)
  }
})

test('voice commands take no arguments and the language is checked', () => {
  for (const name of ['voice.download', 'voice.cancelDownload', 'voice.removeModel']) {
    assert.deepEqual(validateCommand({ name, args: {} }), { name, args: {} })
    assert.equal((validateCommand({ name, args: { url: 'https://evil.test/x' } }) as { code?: string }).code, 'invalid-command')
  }
  assert.equal((validateCommand({ name: 'settings.set', args: { key: 'voiceLanguage', value: 'ru' } }) as { name?: string }).name, 'settings.set')
  assert.equal((validateCommand({ name: 'settings.set', args: { key: 'voiceLanguage', value: 'de' } }) as { code?: string }).code, 'invalid-command')
})

test('language: the environment wins, then the setting, then auto', () => {
  assert.equal(spokenLanguage('uk', 'ru'), 'uk')
  assert.equal(spokenLanguage(undefined, 'ru'), 'ru')
  assert.equal(spokenLanguage('', 'en'), 'en')
  assert.equal(spokenLanguage('xx', 'yy'), 'auto')
  assert.equal(spokenLanguage(undefined, undefined), 'auto')
})

test('the fake model walks missing, downloading, ready and removed without touching disk', async () => {
  const seen: VoiceModel[] = []
  const fake = new FakeVoiceModels((s) => void seen.push(s))
  fake.scenario('rest-voice-quick')
  assert.equal(fake.state().state, 'missing')
  await fake.download()
  assert.equal(fake.state().state, 'downloading')
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(fake.state().state, 'ready')
  assert.equal(fake.state().source, 'flagship')
  await fake.remove()
  assert.equal(fake.state().state, 'missing')
  fake.scenario('rest-voice-ready')
  await assert.rejects(fake.remove(), /no copy/)
})
