import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectJira, disconnectJira } from '../../src/data/areas/rest'
import { team } from '../../src/data/areas/team/service'
import { readOnlyError } from '../../src/data/readonly'
import { validateCommand, type Command } from '../../src/shared/contract'
import { jiraEmailProblem, jiraSiteHost, normaliseJiraSite } from '../../src/shared/jira-site'
import { stub } from './world'

const TOKEN = 'ATATT-secret-token-123'
const EMAIL = 'dev@example.com'

test('site normalisation: bare host, https, trailing slash, path', () => {
  assert.equal(normaliseJiraSite('acme.atlassian.net'), 'https://acme.atlassian.net')
  assert.equal(normaliseJiraSite('https://acme.atlassian.net'), 'https://acme.atlassian.net')
  assert.equal(normaliseJiraSite('  HTTPS://Acme.Atlassian.net/  '), 'https://acme.atlassian.net')
  assert.equal(normaliseJiraSite('acme.atlassian.net/jira/software/projects/A?x=1#top'), 'https://acme.atlassian.net')
  assert.equal(normaliseJiraSite('https://jira.corp.example.com/browse/A-1'), 'https://jira.corp.example.com')
  assert.equal(jiraSiteHost('https://acme.atlassian.net'), 'acme.atlassian.net')
})

test('site normalisation refuses http, user info, ports, IPs, localhost and junk', () => {
  for (const bad of ['http://acme.atlassian.net', 'ftp://acme.atlassian.net', 'user@acme.atlassian.net', 'https://user:pw@acme.atlassian.net', 'https://acme.atlassian.net@evil.com', '10.0.0.1', 'https://192.168.1.5/x', 'localhost', 'https://localhost:8080', 'acme.atlassian.net:8443', '[::1]', 'acme', '', '   ', 'a b.atlassian.net', '-x.atlassian.net', 'acme..net', 'acme.net.', '.net', 'https://']) {
    assert.equal(normaliseJiraSite(bad), null, bad)
  }
  assert.equal(normaliseJiraSite(undefined), null)
  assert.equal(normaliseJiraSite(5), null)
})

test('email validation', () => {
  for (const ok of ['a@b.co', ' dev@example.com ', 'first.last+tag@sub.example.org']) assert.equal(jiraEmailProblem(ok), null, ok)
  for (const bad of ['', '  ', 'dev', 'dev@', '@example.com', 'dev@example', 'a b@example.com', 'a:b@example.com', 'a@@b.co', undefined, 7]) assert.notEqual(jiraEmailProblem(bad), null, String(bad))
})

const answer = (status: number, extra: Record<string, unknown> = {}) => ({ status, ok: status >= 200 && status < 300, type: 'basic', body: null, ...extra }) as unknown as Response

interface Sent { url: string; init: RequestInit }

function harness(reply: () => Response | Promise<Response>) {
  const sent: Sent[] = []
  const fetchStub = (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return reply()
  }) as unknown as typeof fetch
  const s = stub()
  const sets: { path: string[]; value: unknown }[] = []
  Object.assign(team, { api: { snapshot: () => s.ctx.snap, set: (path: string[], value: unknown) => void sets.push({ path, value }) } })
  return { s, sent, fetchStub, sets }
}

const everything = (h: ReturnType<typeof harness>, errors: unknown[] = []) =>
  JSON.stringify({ sets: h.sets, app: h.s.ctx.app.value, snap: h.s.ctx.snap.settings, errors: errors.map((e) => [String(e), (e as Error).message, (e as { error?: unknown }).error]) })

test('connect: verifies with one GET to the entered host, stores once, writes site and email', async () => {
  const h = harness(() => answer(200))
  await connectJira({ site: 'Acme.atlassian.net/', email: ` ${EMAIL} `, token: TOKEN }, h.s.ctx, h.fetchStub)
  assert.equal(h.sent.length, 1)
  const url = new URL(h.sent[0].url)
  assert.equal(url.protocol, 'https:')
  assert.equal(url.host, 'acme.atlassian.net')
  assert.equal(url.pathname, '/rest/api/3/myself')
  assert.equal(h.sent[0].init.method, 'GET')
  assert.equal(h.sent[0].init.redirect, 'manual')
  assert.ok(h.sent[0].init.signal)
  assert.equal((h.sent[0].init.headers as Record<string, string>).Authorization, `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')}`)
  assert.equal(h.s.other.length, 1)
  assert.equal(h.s.other[0].file, 'security')
  assert.deepEqual(h.s.other[0].args, ['-i'])
  assert.match(h.s.other[0].opts.input ?? '', /^add-generic-password -U -s Flagship -a jira-token -w "ATATT-secret-token-123"\n$/)
  assert.equal(h.s.ctx.app.value.settings.jiraSite, 'https://acme.atlassian.net')
  assert.equal(h.s.ctx.app.value.settings.jiraEmail, EMAIL)
  const first = h.sets[0]
  assert.deepEqual(first.path, ['settings', 'connections', 'jira'])
  assert.deepEqual(first.value, { kind: 'jira', state: 'connected', account: 'acme.atlassian.net', required: false, email: EMAIL })
  assert.ok(!everything(h).includes(TOKEN))
  assert.ok(!JSON.stringify(h.s.other.map((c) => [c.file, c.args, c.opts.env, c.opts.cwd])).includes(TOKEN))
})

const FAILURES: [string, () => Response | Promise<Response>, RegExp][] = [
  ['401', () => answer(401), /^Wrong email or token$/],
  ['403', () => answer(403), /^Wrong email or token$/],
  ['404', () => answer(404), /^Site not found$/],
  ['redirect', () => answer(302), /^Site not found$/],
  ['opaque redirect', () => answer(0, { type: 'opaqueredirect', ok: false }), /^Site not found$/],
  ['500', () => answer(500), /did not accept/],
  ['dns', () => Promise.reject(Object.assign(new TypeError(`fetch failed ${TOKEN}`), { cause: { code: 'ENOTFOUND' } })), /^Site not found$/],
  ['refused', () => Promise.reject(Object.assign(new TypeError(`fetch failed ${TOKEN}`), { cause: { code: 'ECONNREFUSED' } })), /^No network/],
  ['timeout', () => Promise.reject(Object.assign(new Error(`timed out ${TOKEN}`), { name: 'TimeoutError' })), /^No network/],
]

for (const [name, reply, message] of FAILURES) {
  test(`connect fails on ${name}: nothing stored, nothing written, token in no error`, async () => {
    const h = harness(reply)
    const err = await connectJira({ site: 'acme.atlassian.net', email: EMAIL, token: TOKEN }, h.s.ctx, h.fetchStub).then(() => null, (e: unknown) => e)
    assert.ok(err)
    assert.match((err as Error).message, message)
    assert.equal(h.s.other.length, 0)
    assert.deepEqual(h.s.ctx.app.value.settings, {})
    assert.deepEqual(h.sets, [])
    assert.ok(!everything(h, [err]).includes(TOKEN))
    assert.equal(new URL(h.sent[0].url).host, 'acme.atlassian.net')
  })
}

test('connect refuses a bad site, email or token before any request', async () => {
  const h = harness(() => answer(200))
  for (const a of [{ site: 'http://acme.atlassian.net', email: EMAIL, token: TOKEN }, { site: 'acme.atlassian.net', email: 'nope', token: TOKEN }, { site: 'acme.atlassian.net', email: EMAIL, token: 'a\nb' }, { email: EMAIL, token: TOKEN }]) {
    const err = await connectJira(a, h.s.ctx, h.fetchStub).then(() => null, (e: unknown) => e)
    assert.ok(err)
    assert.ok(!(err as Error).message.includes(TOKEN))
  }
  assert.equal(h.sent.length, 0)
  assert.equal(h.s.other.length, 0)
})

test('connection.connect through the squad handler uses the global fetch and the same checks', async () => {
  const h = harness(() => answer(200))
  const real = globalThis.fetch
  globalThis.fetch = h.fetchStub
  try {
    await h.s.run({ name: 'connection.connect', args: { kind: 'jira', site: 'acme.atlassian.net', email: EMAIL, token: TOKEN } })
  } finally {
    globalThis.fetch = real
  }
  assert.equal(h.sent.length, 1)
  assert.equal(h.s.other.length, 1)
  assert.equal(h.s.ctx.app.value.settings.jiraEmail, EMAIL)
})

test('validateCommand checks site and email whenever a token comes along', () => {
  const ok = validateCommand({ name: 'connection.connect', args: { kind: 'jira', site: 'acme.atlassian.net', email: EMAIL, token: TOKEN } })
  assert.equal((ok as Command).name, 'connection.connect')
  for (const args of [{ kind: 'jira', token: TOKEN }, { kind: 'jira', site: 'http://acme.atlassian.net', email: EMAIL, token: TOKEN }, { kind: 'jira', site: 'acme.atlassian.net', email: 'x', token: TOKEN }, { kind: 'jira', site: 'acme.atlassian.net', email: EMAIL, token: 'x'.repeat(501) }]) {
    const v = validateCommand({ name: 'connection.connect', args })
    assert.equal((v as { code?: string }).code, 'invalid-command')
    assert.ok(!JSON.stringify(v).includes(TOKEN))
  }
})

test('read-only mode still refuses connection.connect and connection.disconnect', () => {
  for (const name of ['connection.connect', 'connection.disconnect']) {
    const e = readOnlyError({ name, args: {} } as Command, true)
    assert.equal(e?.code, 'read-only')
  }
})

test('disconnect removes site, email and the Keychain item', async () => {
  const h = harness(() => answer(200))
  h.s.ctx.app.update((d) => {
    d.settings.jiraSite = 'https://acme.atlassian.net'
    d.settings.jiraEmail = EMAIL
    d.settings.archiveAfterDays = 7
  })
  await disconnectJira(h.s.ctx)
  assert.deepEqual(h.s.ctx.app.value.settings, { archiveAfterDays: 7 })
  assert.deepEqual(h.s.other.map((c) => [c.file, c.args]), [['security', ['delete-generic-password', '-s', 'Flagship', '-a', 'jira-token']]])
  assert.deepEqual(h.sets.at(-1)?.value, { kind: 'jira', state: 'none', account: '', required: false, email: '' })
})

test('disconnect that cannot remove the Keychain item fails and keeps Jira connected', async () => {
  const h = harness(() => answer(200))
  h.s.ctx.app.update((d) => {
    d.settings.jiraSite = 'https://acme.atlassian.net'
    d.settings.jiraEmail = EMAIL
  })
  const exec = async () => {
    throw Object.assign(new Error('security: timed out'), { code: 'ETIMEDOUT' })
  }
  await assert.rejects(disconnectJira({ ...h.s.ctx, exec } as never), /could not be removed/)
  assert.equal(h.s.ctx.app.value.settings.jiraSite, 'https://acme.atlassian.net')
  assert.equal(h.s.ctx.app.value.settings.jiraEmail, EMAIL)
})

test('disconnect with no Keychain item still clears site and email', async () => {
  const h = harness(() => answer(200))
  h.s.ctx.app.update((d) => {
    d.settings.jiraSite = 'https://acme.atlassian.net'
    d.settings.jiraEmail = EMAIL
  })
  const exec = async () => {
    throw Object.assign(new Error('exit 44'), { code: 44, stderr: 'security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.' })
  }
  await disconnectJira({ ...h.s.ctx, exec } as never)
  assert.equal(h.s.ctx.app.value.settings.jiraSite, undefined)
})

test('site normalisation refuses hex and octal IPv4 forms', () => {
  for (const bad of ['0x7f.0x1', '127.0.0.0x1', 'https://0x7f.1', '0177.0.0.01']) assert.equal(normaliseJiraSite(bad), null, bad)
})
