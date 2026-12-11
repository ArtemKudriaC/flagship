import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { boards as cards } from '../src/renderer/areas/cards/boards'
import { boards as chief } from '../src/renderer/areas/chief/boards'
import { boards as inboxChat } from '../src/renderer/areas/inbox-chat/boards'
import { boards as projects } from '../src/renderer/areas/projects/boards'
import { boards as rest } from '../src/renderer/areas/rest/boards'
import { boards as team } from '../src/renderer/areas/team/boards'

const only = process.env.BOARDS?.split(',')
const specs = [...projects, ...cards, ...inboxChat, ...team, ...chief, ...rest].filter((s) => !only || only.includes(s.board))
const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, 'out')

interface Result { board: string; testid: string; expect: string; ok: boolean; detail?: string }
const results: Result[] = []

let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  fs.mkdirSync(path.join(out, 'screens'), { recursive: true })
  app = await electron.launch({
    args: [root, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-ud-'))}`],
    env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake' },
  })
  page = await app.firstWindow()
  await page.waitForSelector('[data-testid=app]')
  await page.waitForFunction(() => (window as any).__flagship?.store.getState().connected === true)
})

test.afterAll(async () => {
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ total: results.length, failed: results.filter((r) => !r.ok).length, results }, null, 2))
  await app.close()
})

const open = async (route: string, scenario = 'base') => {
  await page.evaluate((n) => (window as any).__flagship.send({ name: 'test.setScenario', args: { name: n } }), scenario)
  await page.evaluate((h) => {
    location.hash = '#/'
  }, route)
  await page.evaluate((h) => {
    location.hash = h
  }, route)
  await page.waitForSelector('[data-testid=app]')
  await page.waitForTimeout(120)
}

async function check(expectation: string, before: number): Promise<string | null> {
  const [kind, ...rest] = expectation.split(':')
  const arg = rest.join(':')
  if (kind === 'route') {
    const [p, q] = arg.split('?')
    const hash = await page.evaluate(() => location.hash)
    const [hp, hq = ''] = hash.replace(/^#/, '').split('?')
    if (hp !== p) return `route is ${hp}, wanted ${p}`
    const want = new URLSearchParams(q ?? '')
    const got = new URLSearchParams(hq)
    for (const [k, v] of want) if (got.get(k) !== v) return `query ${k} is ${got.get(k)}, wanted ${v}`
    return null
  }
  if (kind === 'overlay') {
    const o = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1] ?? '').get('o'))
    return o && (o === arg || o.startsWith(arg)) ? null : `overlay is ${o}, wanted ${arg}`
  }
  if (kind === 'command') {
    const sent: string[] = await page.evaluate(() => [...(window as any).__flagship.sent])
    return sent.slice(before).includes(arg) ? null : `command ${arg} was not sent (sent: ${sent.slice(before).join(', ') || 'none'})`
  }
  if (kind === 'state') {
    return (await page.locator(arg).count()) > 0 ? null : `no element matches ${arg}`
  }
  return `unknown expectation ${expectation}`
}

test('every board: screenshot and every control', async () => {
  test.skip(specs.length === 0, 'no BoardSpecs yet')
  for (const spec of specs) {
    await test.step(spec.board, async () => {
      await open(spec.route, spec.scenario)
      await page.screenshot({ path: path.join(out, 'screens', `${spec.board}.png`), scale: 'css' })
      const size = await page.evaluate(() => [innerWidth, innerHeight])
      expect(size, `${spec.board} window size`).toEqual([1440, 900])
      for (const c of spec.controls) {
        await open(spec.route, spec.scenario)
        const before: number = await page.evaluate(() => (window as any).__flagship.sent.length)
        let problem: string | null = null
        const el = page.getByTestId(c.testid).first()
        try {
          for (const id of c.steps ?? []) {
            await page.getByTestId(id).first().click({ timeout: 2000 })
            await page.waitForTimeout(150)
          }
          for (const f of c.fill ? [c.fill].flat() : []) await page.getByTestId(f.testid).first().fill(f.text, { timeout: 2000 })
          await el.click({ timeout: 2000 })
          await page.waitForTimeout(120)
          problem = await check(c.expect, before)
        } catch (e) {
          problem = `could not click ${c.testid}: ${(e as Error).message.split('\n')[0]}`
        }
        results.push({ board: spec.board, testid: c.testid, expect: c.expect, ok: problem === null, detail: problem ?? undefined })
      }
    })
  }
  const failed = results.filter((r) => !r.ok)
  expect(failed, JSON.stringify(failed, null, 2)).toEqual([])
})
