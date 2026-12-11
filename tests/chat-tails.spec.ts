import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repo = path.resolve(import.meta.dirname, '..')
const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-ct-root-'))
const file = (rel: string) => path.join(fake, rel)
const minute = (i: number) => new Date(Date.parse('2026-12-11T06:00:00Z') + i * 60000).toISOString()
const filler = 'It carries enough words to wrap onto a second row of text. '.repeat(3)

let app: ElectronApplication
let page: Page

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  fs.cpSync(path.join(repo, 'fixtures', 'squad-root'), fake, { recursive: true })
  let chief = ''
  for (let i = 1; i <= 30; i++) {
    const owner = i % 2 === 1
    chief += JSON.stringify({ id: `c${i}`, n: i, ts: minute(i), author: owner ? 'owner' : 'chief', text: `Line ${i}. ${filler}`, steps: [], actions: [] }) + '\n'
  }
  fs.writeFileSync(file('chief/friday-release/messages.jsonl'), chief)
  const cardPath = file('projects/ai-core/cards/AIC-409.json')
  const card = JSON.parse(fs.readFileSync(cardPath, 'utf8'))
  for (let i = 0; i < 30; i++) card.activity.push({ ts: minute(i), who: 'Worker 1', text: `changed file ${i}. ${filler}` })
  fs.writeFileSync(cardPath, JSON.stringify(card, null, 2))
  const zami = file('projects/zami/lead.json')
  fs.writeFileSync(zami, JSON.stringify({ ...JSON.parse(fs.readFileSync(zami, 'utf8')), state: 'stopped', now: '' }, null, 2))
  app = await electron.launch({
    args: [repo, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-ct-'))}`],
    env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake', FLAGSHIP_FAKE_ROOT: fake },
  })
  page = await app.firstWindow()
  await page.waitForSelector('[data-testid="rail"]')
  await page.waitForFunction(() => (window as any).__flagship?.store.getState().connected === true)
})

test.afterAll(async () => {
  await app.close()
})

const wheelUp = async (list: Locator, by: number) => {
  await list.hover()
  await page.mouse.wheel(0, -by)
}

const gap = (list: Locator) => list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)

const cases = [
  {
    name: 'chief drawer',
    route: '#/projects/ai-core?tab=plan&o=chief-chat&c=friday-release',
    root: '[data-testid="chief-log"]',
    input: '[data-testid="chief-composer-input"]',
    row: '[data-testid="chief-thinking"]',
  },
  {
    name: 'card drawer',
    route: '#/cards?o=card:AIC-409',
    root: '[data-testid="card-drawer"]',
    input: '[data-testid="card-composer-input"]',
    row: '[data-testid="answering-row"]',
  },
]

for (const c of cases) {
  test(`${c.name}: scrolling up shows the jump button and it returns to the bottom`, async () => {
    await page.evaluate((r) => { location.hash = r }, c.route)
    const list = page.locator(c.root)
    const jump = page.locator(`${c.root} >> xpath=../*[@data-testid="jump-to-latest"]`)
    await expect(list).toBeVisible()
    await page.waitForTimeout(400)
    if (c.name === 'chief drawer') expect(await gap(list)).toBeLessThan(2)
    await wheelUp(list, 400)
    await page.mouse.wheel(0, 20000)
    await page.waitForTimeout(300)
    await wheelUp(list, 20000)
    await expect(jump).toBeVisible()
    await jump.click()
    await expect(jump).toBeHidden()
    expect(await gap(list)).toBeLessThan(2)
  })

  test(`${c.name}: a newly sent message shows the answering row`, async () => {
    const text = 'Please look at the retry limit.'
    const answered = page.locator(`xpath=//*[contains(text(), "${text}")]/following::*[normalize-space(text())][1]`)
    await page.fill(c.input, text)
    await page.press(c.input, 'Enter')
    await expect(page.locator(c.row).or(answered).first()).toBeVisible({ timeout: 3000 })
    expect(await page.locator('[data-testid="answering-row"], [data-testid="chief-thinking"]').count()).toBeLessThanOrEqual(1)
  })
}

test('card drawer: a stopped lead shows the note and no answering row', async () => {
  await page.evaluate(() => { location.hash = '#/cards?o=card:ZM-88' })
  await expect(page.locator('[data-testid="card-lead-stopped"]')).toBeVisible()
  await page.fill('[data-testid="card-composer-input"]', 'Are you there?')
  await page.press('[data-testid="card-composer-input"]', 'Enter')
  await page.waitForTimeout(500)
  await expect(page.locator('[data-testid="answering-row"]')).toHaveCount(0)
})
