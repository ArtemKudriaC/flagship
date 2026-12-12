import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repo = path.resolve(import.meta.dirname, '..')
const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-att-root-'))
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

let app: ElectronApplication
let page: Page

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  fs.cpSync(path.join(repo, 'fixtures', 'squad-root'), fake, { recursive: true })
  const mr = path.join(fake, 'team', 'mrs', 'ai-core-263.json')
  fs.writeFileSync(mr, JSON.stringify({ ...JSON.parse(fs.readFileSync(mr, 'utf8')), url: 'https://forge.example.test/ai-core/263' }, null, 2))
  app = await electron.launch({
    args: [repo, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-att-'))}`],
    env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake', FLAGSHIP_FAKE_ROOT: fake },
  })
  page = await app.firstWindow()
  await page.waitForSelector('[data-testid="rail"]')
  await page.waitForFunction(() => (window as any).__flagship?.store.getState().connected === true)
})

test.afterAll(async () => {
  await app.close()
})

const paste = (selector: string, name: string) =>
  page.evaluate(
    ([sel, b64, fileName]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], fileName, { type: 'image/png' }))
      document.querySelector(sel)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    },
    [selector, PNG, name],
  )

const go = (route: string) => page.evaluate((r) => void (window.location.hash = r), route)

test('pasting an image into the lead message box adds it, and the sent message shows the picture', async () => {
  await go('#/projects/ai-core?tab=plan')
  const input = page.locator('[data-testid="lead-composer-input"]')
  await input.click()
  await paste('[data-testid="lead-composer-input"]', 'pasted-shot.png')
  await expect(page.locator('[data-testid="lead-composer"] [data-testid="attachment-chip-image"]')).toHaveAttribute('alt', 'pasted-shot.png')
  await input.fill('see this')
  await page.locator('[data-testid="lead-composer-send"]').click()
  const img = page.locator('[data-testid="lead-log"] [data-testid="attachment-image"] img')
  await expect(img).toBeVisible()
  expect(await img.getAttribute('src')).toBe(`data:image/png;base64,${PNG}`)
  expect(await page.evaluate(() => (window as any).__flagship.sent.includes('lead.tell'))).toBe(true)
  await expect(page.locator('[data-testid="lead-log"] .msg-bubble', { hasText: 'see this' })).toHaveCount(1)
})

test('a file picked from disk keeps its real path, so squad can attach it', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-pick-')), 'picked.png')
  fs.writeFileSync(file, Buffer.from(PNG, 'base64'))
  await go('#/projects/zami?tab=plan')
  await page.locator('[data-testid="lead-composer-file"]').setInputFiles(file)
  await expect(page.locator('[data-testid="lead-composer"] [data-testid="attachment-chip"]')).toHaveCount(1)
  await page.locator('[data-testid="lead-composer-input"]').fill('from disk')
  await page.locator('[data-testid="lead-composer-send"]').click()
  const kept = await page.evaluate(() => {
    const all = Object.values((window as any).__flagship.store.getState().snap.messages['lead-zami'] ?? {}) as any[]
    return all.flatMap((m) => m.attachments ?? []).find((a: any) => a.name === 'picked.png')
  })
  expect(fs.realpathSync(kept.path)).toBe(fs.realpathSync(file))
  expect(kept.data).toBeUndefined()
})

test('pasting an image works in the chat message box too', async () => {
  await go('#/chat/lead-ai-core')
  await page.locator('[data-testid="composer-input"]').click()
  await paste('[data-testid="composer-input"]', 'chat-shot.png')
  await expect(page.locator('[data-testid="attachment-chip-image"]')).toHaveAttribute('alt', 'chat-shot.png')
})

test('pasting plain text is left to the text field', async () => {
  await go('#/projects/ai-core?tab=plan')
  const handled = await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'just words')
    const e = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
    document.querySelector('[data-testid="lead-composer-input"]')!.dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(handled).toBe(false)
})

test('a merge request with a web address has a link that opens it', async () => {
  await go('#/team/mrs?mr=ai-core-263')
  await page.locator('[data-testid="mr-detail"]').waitFor()
  const link = page.locator('[data-testid="open-mr"]')
  await expect(link).toBeVisible()
  expect(await link.getAttribute('href')).toBe('https://forge.example.test/ai-core/263')
  expect(await link.getAttribute('target')).toBe('_blank')
})

test('a merge request with no screenshots, reviewer or rounds shows no placeholders', async () => {
  await go('#/cards')
  await page.waitForFunction(() => Object.keys((window as any).__flagship.store.getState().snap.cards).length > 0)
  const key: string = await page.evaluate(() => {
    const store = (window as any).__flagship.store
    const s = store.getState()
    const c = Object.values(s.snap.cards)[0] as any
    const review = { reviewer: '', round: 0, maxRounds: 0, comments: [], mr: { id: '16', url: 'https://gitlab.com/g/r/-/merge_requests/16', ci: 'passed', description: 'Adds the cover.' } }
    store.setState({ snap: { ...s.snap, cards: { ...s.snap.cards, [c.key]: { ...c, state: 'review', review } } } })
    return c.key
  })
  await go(`#/cards?o=card:${encodeURIComponent(key)}`)
  await expect(page.locator('[data-testid="card-mr-panel"]')).toBeVisible()
  await expect(page.locator('[data-testid="shot-before"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="card-mr-panel"]')).not.toContainText('Reviewer')
  await expect(page.locator('.cards-rounds')).toHaveCount(0)
  await page.screenshot({ path: path.join(repo, 'out', 'chat-feedback', 'mr-no-placeholders.png') })
})
