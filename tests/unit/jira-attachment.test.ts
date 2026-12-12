import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JiraClient } from '../../src/data/areas/team/jira'
import { ATTACHMENT_TEXT, AttachmentCache, AttachmentError, MAX_IMAGE, allowedHost, fetchAttachment, sniffImage } from '../../src/data/areas/team/jira-attachment'
import { COMMANDS, validateCommand } from '../../src/shared/contract'

const TOKEN = 'sekret-token-0123456789'
const SITE = 'https://acme.invalid'
const AUTH = `Basic ${Buffer.from(`me@acme.invalid:${TOKEN}`).toString('base64')}`
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)])
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(16)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])

interface Call { url: string; auth?: string }
const transport = (routes: Record<string, () => Response>) => {
  const calls: Call[] = []
  const doFetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization })
    const make = routes[url]
    return make ? make() : new Response('missing', { status: 404 })
  }) as unknown as typeof fetch
  return { calls, doFetch }
}
const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } })
const image = (bytes: Buffer, headers: Record<string, string> = {}) => () => new Response(new Uint8Array(bytes), { status: 200, headers })
const content = `${SITE}/rest/api/3/attachment/content/77`

const reason = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    assert.ok(e instanceof AttachmentError, String(e))
    assert.ok(!String(e.message).includes(TOKEN) && !String(e.message).includes('http'))
    return e.reason
  }
  return 'none'
}

test('the content url is on the site origin with the credential, and images come back as bytes', async () => {
  for (const [bytes, mime] of [[PNG, 'image/png'], [JPEG, 'image/jpeg'], [GIF, 'image/gif'], [WEBP, 'image/webp']] as const) {
    const t = transport({ [content]: image(bytes, { 'content-type': 'application/octet-stream' }) })
    const got = await fetchAttachment(SITE, AUTH, '77', false, t.doFetch)
    assert.equal(got.mime, mime)
    assert.deepEqual(Buffer.from(got.data, 'base64'), bytes)
    assert.deepEqual(t.calls, [{ url: content, auth: AUTH }])
  }
})

test('thumbnails use the thumbnail route', async () => {
  const url = `${SITE}/rest/api/3/attachment/thumbnail/77`
  const t = transport({ [url]: image(PNG) })
  assert.equal((await fetchAttachment(SITE, AUTH, '77', true, t.doFetch)).mime, 'image/png')
})

test('a redirect to an Atlassian host is followed without the credential', async () => {
  const media = 'https://api.media.atlassian.com/file/abc/binary?token=signed&client=x'
  const t = transport({ [content]: redirect(media), [media]: image(PNG) })
  const got = await fetchAttachment(SITE, AUTH, '77', false, t.doFetch)
  assert.equal(got.mime, 'image/png')
  assert.equal(t.calls[1].url, media)
  assert.equal(t.calls[1].auth, undefined)
})

test('a redirect to a foreign host, to http, or round the loop is refused', async () => {
  for (const to of ['https://evil.invalid/x.png', 'http://api.media.atlassian.com/x', 'https://atlassian.net.evil.invalid/x', 'https://notatlassian.com/x', 'ftp://acme.invalid/x', 'data:image/png;base64,AAAA']) {
    const t = transport({ [content]: redirect(to) })
    assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, t.doFetch)), 'failed', to)
    assert.equal(t.calls.length, 1)
  }
  const loop = transport({ [content]: redirect(content) })
  assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, loop.doFetch)), 'failed')
  assert.ok(loop.calls.length <= 6)
})

test('only the site and the Atlassian hosts are allowed', () => {
  const site = new URL(SITE)
  const ok = ['https://acme.invalid/a', 'https://x.atlassian.net/a', 'https://atlassian.com/a', 'https://api.media.atlassian.com/a', 'https://x.atl-paas.net/a']
  const no = ['http://acme.invalid/a', 'https://acme.invalid.evil/a', 'https://evilatlassian.net/a', 'https://atlassian.net.evil.invalid/a', 'https://other.invalid:8443/a']
  assert.deepEqual(ok.filter((u) => !allowedHost(new URL(u), site)), [])
  assert.deepEqual(no.filter((u) => allowedHost(new URL(u), site)), [])
})

test('a site that is not https, a bad id or a missing route fail without a request', async () => {
  const t = transport({})
  assert.equal(await reason(fetchAttachment('http://acme.invalid', AUTH, '77', false, t.doFetch)), 'failed')
  assert.equal(await reason(fetchAttachment('not a url', AUTH, '77', false, t.doFetch)), 'failed')
  assert.equal(await reason(fetchAttachment(SITE, AUTH, '../../myself', false, t.doFetch)), 'failed')
  assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, t.doFetch)), 'failed')
  assert.equal(t.calls.length, 1)
})

test('more than 10 MB is refused, by header and by counting the stream', async () => {
  const big = Buffer.alloc(MAX_IMAGE + 1)
  PNG.copy(big)
  const header = transport({ [content]: image(PNG, { 'content-length': String(MAX_IMAGE + 1) }) })
  assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, header.doFetch)), 'too-large')
  const stream = transport({ [content]: image(big) })
  assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, stream.doFetch)), 'too-large')
  const edge = Buffer.alloc(MAX_IMAGE)
  PNG.copy(edge)
  assert.equal((await fetchAttachment(SITE, AUTH, '77', false, transport({ [content]: image(edge) }).doFetch)).mime, 'image/png')
})

test('svg, html, text and empty answers are never shown inline, whatever they claim to be', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  for (const [bytes, type] of [[svg, 'image/svg+xml'], [svg, 'image/png'], [Buffer.from('<html></html>'), 'image/png'], [Buffer.from('hello'), 'text/plain'], [Buffer.alloc(0), 'image/png']] as const) {
    const t = transport({ [content]: image(bytes, { 'content-type': type }) })
    assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, t.doFetch)), 'not-image')
  }
  assert.equal(sniffImage(svg), null)
})

test('Jira errors and network errors become fixed messages without the token or a url', async () => {
  for (const status of [401, 403, 404, 500]) {
    const t = transport({ [content]: () => new Response(`denied for ${AUTH} ${TOKEN}`, { status }) })
    assert.equal(await reason(fetchAttachment(SITE, AUTH, '77', false, t.doFetch)), 'failed')
  }
  const boom = (async () => {
    throw new Error(`connect failed to ${content} with ${AUTH} and ${TOKEN}`)
  }) as unknown as typeof fetch
  const r = await fetchAttachment(SITE, AUTH, '77', false, boom).catch((e: Error) => e)
  assert.ok(r instanceof AttachmentError)
  assert.equal(r.message, ATTACHMENT_TEXT.failed)
  assert.ok(!JSON.stringify(r).includes(TOKEN))
})

test('the client sends the credential only to the site, returns no token, and caches', async () => {
  const urls: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    urls.push(String(url))
    assert.equal((init?.headers as Record<string, string>).Authorization, AUTH)
    return new Response(new Uint8Array(PNG), { status: 200 })
  }) as typeof fetch
  try {
    const client = new JiraClient({ site: SITE, email: 'me@acme.invalid', projects: {} }, TOKEN)
    const a = await client.attachment('77', false)
    const b = await client.attachment('77', false)
    assert.deepEqual(a, b)
    assert.equal(urls.length, 1)
    assert.ok(!JSON.stringify(a).includes(TOKEN) && !JSON.stringify(a).includes(AUTH))
    await client.attachment('77', true)
    assert.equal(urls.length, 2)
  } finally {
    globalThis.fetch = real
  }
})

test('the cache holds a small number of entries and a bounded size', () => {
  const cache = new AttachmentCache()
  for (let i = 0; i < 40; i++) cache.set(`k${i}`, { mime: 'image/png', data: 'AAAA' })
  assert.equal(cache.size, 16)
  assert.equal(cache.get('k0'), undefined)
  assert.ok(cache.get('k39'))
  const heavy = new AttachmentCache()
  const chunk = 'A'.repeat(10 * 1024 * 1024)
  for (let i = 0; i < 5; i++) heavy.set(`h${i}`, { mime: 'image/png', data: chunk })
  assert.equal(heavy.size, 2)
  heavy.set('huge', { mime: 'image/png', data: 'A'.repeat(25 * 1024 * 1024) })
  assert.equal(heavy.get('huge'), undefined)
})

test('the commands only accept a numeric attachment id and an issue key', () => {
  assert.ok('jira.attachment' in COMMANDS && 'jira.open' in COMMANDS)
  const code = (name: string, args: Record<string, unknown>) => (validateCommand({ name, args }) as { code?: string }).code
  assert.equal(code('jira.attachment', { id: '12345' }), undefined)
  assert.equal(code('jira.attachment', { id: '12345', thumb: true }), undefined)
  for (const id of ['../x', '12/34', '', '1e3', 'abc', '1'.repeat(30)]) assert.equal(code('jira.attachment', { id }), 'invalid-command', id)
  assert.equal(code('jira.open', { key: 'AIC-409' }), undefined)
  for (const key of ['aic-1', 'AIC', '../myself', 'AIC-1?expand=x', 'A-1/comment']) assert.equal(code('jira.open', { key }), 'invalid-command', key)
})
