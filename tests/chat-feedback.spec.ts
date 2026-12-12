import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repo = path.resolve(import.meta.dirname, '..')
const shots = path.join(repo, 'out', 'chat-feedback')
const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-cf-root-'))
const file = (rel: string) => path.join(fake, rel)

const row = (n: number, author: string, text: string, ts: string) =>
  JSON.stringify({ id: `m${n}`, n, ts, author, text, attachments: [], cards: [] }) + '\n'

const minute = (i: number) => new Date(Date.parse('2026-12-11T06:00:00Z') + i * 60000).toISOString()

const longThread = (lead: string, count: number, endOnOwner: boolean) => {
  let out = ''
  for (let i = 1; i <= count; i++) {
    const owner = endOnOwner ? (count - i) % 2 === 0 : (count - i) % 2 === 1
    out += row(i, owner ? 'owner' : `lead:${lead}`, `Line ${i} of the thread. ${'It carries enough words to wrap onto a second row of text. '.repeat(i % 3)}`, minute(i))
  }
  return out
}

const write = (rel: string, data: unknown) => fs.writeFileSync(file(rel), JSON.stringify(data, null, 2))
const read = (rel: string) => JSON.parse(fs.readFileSync(file(rel), 'utf8'))

let app: ElectronApplication
let page: Page

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  fs.cpSync(path.join(repo, 'fixtures', 'squad-root'), fake, { recursive: true })
  fs.mkdirSync(shots, { recursive: true })
  fs.writeFileSync(file('threads/lead-ai-core/messages.jsonl'), longThread('ai-core', 60, false))
  fs.mkdirSync(file('threads/lead-habits-ios'), { recursive: true })
  write('threads/lead-habits-ios/thread.json', { id: 'lead-habits-ios', members: [], archived: false, unread: 0, updatedAt: minute(40), kind: 'lead', project: 'habits-ios', title: 'habits-ios' })
  fs.writeFileSync(file('threads/lead-habits-ios/messages.jsonl'), longThread('habits-ios', 6, true))
  fs.writeFileSync(file('threads/lead-zami/messages.jsonl'), longThread('zami', 6, true))
  write('projects/zami/lead.json', { ...read('projects/zami/lead.json'), state: 'stopped', status: { icon: 'stopped', text: 'Stopped' }, now: '' })
  app = await electron.launch({
    args: [repo, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-cf-'))}`],
    env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake', FLAGSHIP_FAKE_ROOT: fake },
  })
  page = await app.firstWindow()
  await page.waitForSelector('[data-testid="rail"]')
  await page.waitForFunction(() => (window as any).__flagship?.store.getState().connected === true)
})

test.afterAll(async () => {
  await app.close()
})

const open = async (route: string) => {
  await page.evaluate((r) => { location.hash = r }, route)
  await page.waitForSelector('[data-testid="message-list"], [data-testid="lead-log"], [data-testid="chief-log"]')
}

const wheelUp = async (list: Locator, by: number) => {
  await list.hover()
  await page.mouse.wheel(0, -by)
}

const gap = (list: Locator) => list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)

const incoming = (lead: string, text: string): string => {
  const rel = `threads/lead-${lead}/messages.jsonl`
  const n = fs.readFileSync(file(rel), 'utf8').split('\n').filter(Boolean).length + 1
  fs.appendFileSync(file(rel), row(n, `lead:${lead}`, text, new Date().toISOString()))
  return `m${n}`
}

test('jump to latest appears when scrolled up, counts new messages and does not move the list', async () => {
  await open('#/chat/lead-ai-core')
  const list = page.locator('[data-testid="message-list"]')
  const jump = page.locator('[data-testid="jump-to-latest"]')
  await expect(list.locator('[data-testid="msg-m60"]')).toBeVisible()
  await page.waitForTimeout(400)
  await expect(jump).toBeHidden()
  expect(await gap(list)).toBeLessThan(2)
  expect(await page.locator('[data-testid="answering-row"]').count()).toBe(0)

  await wheelUp(list, 1200)
  await expect(jump).toBeVisible()
  await expect(jump).toHaveAttribute('aria-label', 'Jump to latest')
  const box = await jump.boundingBox()
  expect(box?.width).toBe(32)
  expect(box?.height).toBe(32)
  await page.screenshot({ path: path.join(shots, 'jump-visible.png') })

  const before = await list.evaluate((el) => el.scrollTop)
  const first = incoming('ai-core', 'A new line arrives while you read above.')
  await expect(page.locator('[data-testid="jump-badge"]')).toHaveText('1')
  await page.waitForTimeout(300)
  expect(await list.evaluate((el) => el.scrollTop)).toBe(before)
  await page.screenshot({ path: path.join(shots, 'jump-badge.png') })

  await jump.click()
  await expect(jump).toBeHidden()
  await expect(page.locator('[data-testid="jump-badge"]')).toHaveCount(0)
  expect(await gap(list)).toBeLessThan(2)
  await expect(list.locator(`[data-testid="msg-${first}"]`)).toBeVisible()
})

test('a new message keeps the list pinned while at the bottom, and End jumps from the keyboard', async () => {
  const list = page.locator('[data-testid="message-list"]')
  const second = incoming('ai-core', 'Another line while you sit at the bottom.')
  await expect(list.locator(`[data-testid="msg-${second}"]`)).toBeVisible()
  await expect.poll(() => gap(list), { timeout: 2000 }).toBeLessThan(2)
  await expect(page.locator('[data-testid="jump-to-latest"]')).toBeHidden()

  await wheelUp(list, 20000)
  await expect(page.locator('[data-testid="jump-to-latest"]')).toBeVisible()
  await list.focus()
  await page.keyboard.press('End')
  await expect(page.locator('[data-testid="jump-to-latest"]')).toBeHidden()
  expect(await gap(list)).toBeLessThan(2)
})

test('sending shows the answering row at once and the answer removes it', async () => {
  const list = page.locator('[data-testid="message-list"]')
  const rowEl = page.locator('[data-testid="answering-row"]')
  await wheelUp(list, 20000)
  await expect(page.locator('[data-testid="jump-to-latest"]')).toBeVisible()
  await page.fill('[data-testid="composer-input"]', 'Please look at the retry limit.')
  await page.press('[data-testid="composer-input"]', 'Enter')
  await expect(rowEl).toBeVisible({ timeout: 1000 })
  await expect(rowEl.locator('[data-testid="answering-dots"]')).toBeVisible()
  await expect(page.locator('[data-testid="jump-to-latest"]')).toBeHidden()
  expect(await gap(list)).toBeLessThan(2)
  await expect(rowEl.locator('[data-testid="answering-now"]')).toHaveCount(0)
  await page.screenshot({ path: path.join(shots, 'answering-dots.png') })

  write('projects/ai-core/lead.json', { ...read('projects/ai-core/lead.json'), now: 'reading the retry limit', nowAt: new Date().toISOString() })
  await expect(rowEl.locator('[data-testid="answering-now"]')).toHaveText('reading the retry limit')
  expect(await gap(list)).toBeLessThan(2)
  await page.screenshot({ path: path.join(shots, 'answering-now.png') })

  fs.mkdirSync(file('lead-live'), { recursive: true })
  write('lead-live/ai-core.json', { project: 'ai-core', turn: 't9', steps: [{ ts: minute(1), text: 'Running squad status' }, { ts: minute(2), text: 'Reading retry.md' }], text: 'The limit is set in retry.md', done: false })
  await expect(rowEl.locator('[data-testid="answering-step"]')).toHaveText(['Running squad status', 'Reading retry.md'])
  await expect(rowEl.locator('[data-testid="answering-text"]')).toHaveText('The limit is set in retry.md')
  await expect(rowEl.locator('[data-testid="answering-now"]')).toHaveCount(0)
  await page.screenshot({ path: path.join(shots, 'answering-live.png') })
  await expect(rowEl.locator('[data-testid="answering-stop"]')).toHaveCount(0)

  write('lead-live/ai-core.json', {
    project: 'ai-core', turn: 't10', stream: true, done: false, text: 'Checking the retry limit',
    steps: [{ ts: minute(3), text: 'Read retry.md' }],
    todos: [{ id: '1', text: 'Find the limit', status: 'completed' }, { id: '2', text: 'Checking the tests', status: 'in_progress' }, { id: '3', text: 'Answer', status: 'pending' }],
  })
  await expect(rowEl.locator('[data-testid="answering-todo"]')).toHaveText(['Find the limit', 'Checking the tests', 'Answer'])
  await expect(rowEl.locator('[data-testid="answering-todo"]').nth(1)).toHaveAttribute('data-status', 'in_progress')
  await page.screenshot({ path: path.join(shots, 'answering-stream.png') })
  const sentBefore: number = await page.evaluate(() => (window as any).__flagship.sent.length)
  await rowEl.locator('[data-testid="answering-stop"]').click()
  await expect.poll(() => page.evaluate((n) => (window as any).__flagship.sent.slice(n), sentBefore)).toContain('lead.interrupt')
  write('lead-live/ai-core.json', { project: 'ai-core', steps: [], text: '', done: true })
  await expect(rowEl.locator('[data-testid="answering-live"]')).toHaveCount(0)

  incoming('ai-core', 'The retry limit stays at 2.')
  await expect(rowEl).toHaveCount(0)
  expect(await gap(list)).toBeLessThan(2)
})

test('an asleep lead and a stopped lead show one muted line instead of dots', async () => {
  await open('#/chat/lead-habits-ios')
  const line = page.locator('[data-testid="answering-line"]')
  await page.fill('[data-testid="composer-input"]', 'Are you there?')
  await page.press('[data-testid="composer-input"]', 'Enter')
  await expect(line).toHaveText('habits-ios lead is asleep, it answers when it wakes')
  await expect(page.locator('[data-testid="answering-dots"]')).toHaveCount(0)
  await page.screenshot({ path: path.join(shots, 'asleep.png') })

  await open('#/chat/lead-zami')
  await page.fill('[data-testid="composer-input"]', 'Are you there?')
  await page.press('[data-testid="composer-input"]', 'Enter')
  await expect(line).toHaveText('zami lead is stopped')
  await expect(page.locator('[data-testid="answering-dots"]')).toHaveCount(0)
  await page.screenshot({ path: path.join(shots, 'stopped.png') })
})

test('the lead chat on the Projects screen has the button and the row too', async () => {
  await open('#/projects/ai-core')
  const log = page.locator('[data-testid="lead-log"]')
  const jump = page.locator('[data-testid="lead-panel"] [data-testid="jump-to-latest"]')
  await expect(page.locator('[data-testid="lead-panel"]').getByText('The retry limit stays at 2.')).toBeVisible()
  await expect(jump).toBeHidden()
  await wheelUp(log, 20000)
  await expect(jump).toBeVisible()
  await page.screenshot({ path: path.join(shots, 'projects-jump.png') })
  await page.fill('[data-testid="lead-composer-input"]', 'And one more thing for the lead.')
  await page.press('[data-testid="lead-composer-input"]', 'Enter')
  await expect(page.locator('[data-testid="lead-panel"] [data-testid="answering-dots"]')).toBeVisible({ timeout: 1000 })
  await expect(jump).toBeHidden()
  expect(await gap(log)).toBeLessThan(2)
  await page.screenshot({ path: path.join(shots, 'projects-answering.png') })
})

test('a chat left open stays read when new messages arrive in it', async () => {
  await open('#/chat/lead-ai-core')
  const badge = page.locator('[data-testid="thread-lead-ai-core"] .ic-badge')
  const bump = (unread: number) =>
    page.evaluate((u) => {
      const store = (window as any).__flagship.store
      const s = store.getState()
      const t = s.snap.threads['lead-ai-core']
      store.setState({ snap: { ...s.snap, threads: { ...s.snap.threads, 'lead-ai-core': { ...t, unread: u, updatedAt: new Date(Date.now() + u).toISOString() } } } })
    }, unread)
  await bump(1)
  await expect(badge).toHaveText('1')
  await expect(badge).toHaveCount(0, { timeout: 6000 })
  await bump(2)
  await expect(badge).toHaveText('2')
  await expect(badge).toHaveCount(0, { timeout: 6000 })
})

test('a Chief history of weeks renders only the rows on screen and opens at the newest', async () => {
  await page.evaluate(() => {
    const store = (window as any).__flagship.store
    const s = store.getState()
    const messages: Record<string, unknown> = {}
    const start = Date.parse('2026-11-01T08:00:00Z')
    for (let i = 1; i <= 3000; i++) {
      const id = `w${i}`
      messages[id] = { id, n: i, ts: new Date(start + i * 60000).toISOString(), author: i % 2 ? 'owner' : 'chief', text: `Week line ${i}`, steps: [], actions: [] }
    }
    store.setState({ snap: { ...s.snap, chief: { ...s.snap.chief, weeks: { id: 'weeks', title: 'weeks', updatedAt: '2026-12-31T00:00:00Z', messages } } } })
  })
  await open('#/chief')
  await expect(page.locator('[data-testid="chief-msg-w3000"]')).toBeVisible()
  const rows = await page.locator('[data-testid="chief-log"] [data-testid^="chief-msg-"]').count()
  expect(rows).toBeLessThan(80)
})

test('the lead chat on the Projects screen renders only the rows on screen for a long history', async () => {
  await page.evaluate(() => {
    const store = (window as any).__flagship.store
    const s = store.getState()
    const messages: Record<string, unknown> = {}
    const start = Date.parse('2026-11-01T08:00:00Z')
    for (let i = 1; i <= 3000; i++) messages[`p${i}`] = { id: `p${i}`, n: i, ts: new Date(start + i * 60000).toISOString(), author: i % 2 ? 'owner' : 'lead:ai-core', text: `Panel line ${i}`, attachments: [], cards: [] }
    store.setState({ snap: { ...s.snap, messages: { ...s.snap.messages, 'lead-ai-core': messages } } })
  })
  await open('#/projects/ai-core')
  const log = page.locator('[data-testid="lead-log"]')
  await expect(log.getByText('Panel line 3000')).toBeVisible()
  expect(await log.getByText(/^Panel line \d+$/).count()).toBeLessThan(80)
})

test('an open lead question shows in its chat with answer buttons that send the answer', async () => {
  await page.evaluate(() => {
    const store = (window as any).__flagship.store
    const s = store.getState()
    const ask = { id: 'q-chat', project: 'ai-core', kind: 'question', title: 'Redraw three covers?', detail: '', options: ['(a) redraw', '(b) code only'], default: '(a)', risk: 'low', createdAt: '2026-12-12T22:30:00Z', status: 'open', actions: [] }
    store.setState({ snap: { ...s.snap, asks: { ...s.snap.asks, 'q-chat': ask } } })
  })
  await open('#/chat/lead-ai-core')
  const card = page.locator('[data-testid="chat-ask-q-chat"]')
  await expect(card).toContainText('Redraw three covers?')
  await expect(page.locator('[data-testid="chat-ask-q-chat-0"]')).toHaveText('(a) redraw')
  await page.screenshot({ path: path.join(shots, 'chat-ask.png') })
  const before: number = await page.evaluate(() => (window as any).__flagship.sent.length)
  await page.click('[data-testid="chat-ask-q-chat-0"]')
  expect(await page.evaluate((n) => (window as any).__flagship.sent.slice(n), before)).toContain('ask.answer')
})

test('an image in a chat shows as a large preview at its own proportions', async () => {
  await open('#/chat/lead-zami')
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1600
    c.height = 900
    const g = c.getContext('2d')!
    g.fillStyle = '#888'
    g.fillRect(0, 0, 1600, 900)
    return c.toDataURL('image/png').split(',')[1]
  })
  fs.appendFileSync(file('threads/lead-zami/messages.jsonl'), JSON.stringify({ id: 'm-img', n: 99, ts: new Date().toISOString(), author: 'owner', text: 'Look at this', attachments: [{ id: 'img1', name: 'shot.png', kind: 'image', size: 'PNG, 10 KB', data }], cards: [] }) + '\n')
  const img = page.locator('[data-testid="attachment-img1"] img')
  await expect(img).toBeVisible({ timeout: 8000 })
  const box = (await img.boundingBox())!
  expect(box.width).toBeGreaterThan(500)
  expect(box.width).toBeLessThanOrEqual(561)
  expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.05)
  const frame = (await page.locator('[data-testid="attachment-img1"]').boundingBox())!
  expect(Math.abs(frame.width - box.width)).toBeLessThan(2)
  await page.screenshot({ path: path.join(shots, 'chat-image.png') })
})

test('a pasted image shows as a square thumbnail in the composer', async () => {
  await open('#/chat/lead-zami')
  await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 800
    c.height = 400
    c.getContext('2d')!.fillRect(0, 0, 800, 400)
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'))
    const dt = new DataTransfer()
    dt.items.add(new File([blob], 'pasted.png', { type: 'image/png' }))
    const input = document.querySelector('[data-testid="composer-input"], textarea') as HTMLElement
    input.focus()
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  const thumb = page.locator('[data-testid="attachment-chip-image"]').first()
  await expect(thumb).toBeVisible()
  const box = (await thumb.boundingBox())!
  expect(Math.round(box.width)).toBe(140)
  expect(Math.round(box.height)).toBe(140)
  await page.screenshot({ path: path.join(shots, 'composer-thumb.png') })
})

test('a tag of another lead is highlighted in a lead message, an email is not', async () => {
  await open('#/chat/lead-zami')
  fs.appendFileSync(file('threads/lead-zami/messages.jsonl'), row(98, 'lead:zami', 'Noted.\n@lead-ai-core: please make it a rule. Mail a@b.com', new Date().toISOString()))
  const msg = page.locator('[data-testid="msg-m98"]')
  await expect(msg.locator('.ic-mention')).toHaveText('@lead-ai-core', { timeout: 8000 })
  await expect(msg.locator('.ic-mention')).toHaveCount(1)
  await msg.scrollIntoViewIfNeeded()
  await page.screenshot({ path: path.join(shots, 'mention.png') })
})
