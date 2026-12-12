import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { SourceError } from '../../src/data/source'
import { readPreview, savePasted } from '../../src/data/squad/attach'
import { mergeMessages } from '../../src/renderer/areas/inbox-chat/threads'
import type { Message } from '../../src/shared/contract'
import { stub } from './world'

const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex')
const code = (c: string) => (e: unknown) => e instanceof SourceError && e.error.code === c
const attached = (s: ReturnType<typeof stub>) => s.squad.map((c) => c.args).filter((a) => a[0] === 'post').map((a) => a.slice(a.indexOf('--attach')))

test('a picked file goes to squad post with --attach and its path', async () => {
  const s = stub()
  await s.run({ name: 'lead.tell', args: { project: 'app', text: 'see', attachments: [{ id: '1', name: 'a.png', kind: 'image', size: '1 KB', path: '/Users/me/a.png' }] } })
  assert.deepEqual(attached(s), [['--attach', '/Users/me/a.png']])
})

test('a pasted image is saved in the app folder first, then attached from there', async () => {
  const s = stub()
  await s.run({ name: 'thread.post', args: { thread: 'lead-app', text: 'see', attachments: [{ id: '1', name: '../../evil name?.png', kind: 'image', size: '1 KB', data: PNG.toString('base64') }] } })
  const [[flag, file]] = attached(s)
  assert.equal(flag, '--attach')
  assert.equal(path.dirname(file), path.join(s.dir, 'attachments'))
  assert.match(path.basename(file), /^\d+-0-evil_name_\.png$/)
  assert.deepEqual(fs.readFileSync(file), PNG)
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})

test('a file with neither a path nor content is refused and nothing is sent', async () => {
  const s = stub()
  await assert.rejects(s.run({ name: 'lead.tell', args: { project: 'app', text: 'see', attachments: [{ id: '1', name: 'a.png', kind: 'image', size: '1 KB' }] } }), code('invalid-command'))
  assert.equal(s.squad.length, 0)
})

test('a pasted file over 20 MB is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-att-'))
  assert.throws(() => savePasted([{ name: 'big.png', data: Buffer.alloc(20 * 1024 * 1024 + 1).toString('base64') }], dir), code('invalid-command'))
  assert.equal(fs.existsSync(path.join(dir, 'attachments')), false)
})

test('chief.send names the attached files in the question, a pasted one by its saved path', async () => {
  const s = stub()
  await s.run({ name: 'chief.send', args: { text: 'look', attachments: [{ id: '1', name: 'a.png', kind: 'image', size: '1 KB', path: '/Users/me/a.png' }, { id: '2', name: 'b.png', kind: 'image', size: '1 KB', data: PNG.toString('base64') }] } })
  const ask = s.squad.map((c) => c.args).find((a) => a[1] === 'ask')
  assert.ok(ask)
  const [first, ...rest] = ask[2].split('\n\nAttached files on this Mac:\n')
  assert.equal(first, 'look')
  const lines = rest.join('').split('\n')
  assert.equal(lines[0], '- /Users/me/a.png')
  assert.ok(lines[1].startsWith(`- ${path.join(s.dir, 'attachments')}${path.sep}`))
  assert.ok(fs.existsSync(lines[1].slice(2)))
})

test('a preview is read only for an image inside the squad thread folders or the app folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-prev-'))
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-prev-own-'))
  const inThread = path.join(root, '.claude', 'squad', 'app', 'threads', 't1', 'a.png')
  const inOwn = path.join(own, 'attachments', 'b.jpg')
  const outside = path.join(root, 'secret.png')
  const text = path.join(root, '.claude', 'squad', 'app', 'threads', 't1', 'notes.md')
  for (const f of [inThread, inOwn, outside, text]) {
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, PNG)
  }
  const roots = { root, userData: own }
  assert.deepEqual(readPreview(inThread, roots), { mime: 'image/png', data: PNG.toString('base64') })
  assert.equal(readPreview(inOwn, roots).mime, 'image/jpeg')
  assert.throws(() => readPreview(outside, roots), code('invalid-command'))
  assert.throws(() => readPreview(text, roots), code('invalid-command'))
  assert.throws(() => readPreview(path.join(root, '.claude', 'squad', 'app', 'threads', 't1', '..', '..', '..', '..', '..', 'secret.png'), roots), code('invalid-command'))
  assert.throws(() => readPreview(path.join(path.dirname(inThread), 'gone.png'), roots), code('not-found'))
})

const msg = (id: string, ts: string, text = 'hello'): Message => ({ id, n: 0, ts, author: 'owner', text, attachments: [], cards: [] })

test('a pending message leaves once the real one arrives, even when squad stamped it up to 5 seconds earlier', () => {
  const pending = msg('pending-1', '2026-12-12T20:00:21.400Z')
  const ids = (real: Message) => mergeMessages({ a: real, b: pending }).map((m) => m.id)
  assert.deepEqual(ids(msg('m1', '2026-12-12T20:00:21Z')), ['m1'])
  assert.deepEqual(ids(msg('m1', '2026-12-12T20:00:17.000Z')), ['m1'])
  assert.deepEqual(ids(msg('m1', '2026-12-12T19:58:00Z')).sort(), ['m1', 'pending-1'])
  assert.deepEqual(ids(msg('m1', '2026-12-12T20:00:21Z', 'other')).sort(), ['m1', 'pending-1'])
})
