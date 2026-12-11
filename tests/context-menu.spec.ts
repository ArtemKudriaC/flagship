import { _electron as electron, expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('right-click on a board card opens quick actions', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-ctx-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userData}`], env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake' } })
  const page = await app.firstWindow()
  await page.waitForSelector('[data-testid="rail"]')
  await page.evaluate(() => { location.hash = '#/cards?v=board' })
  const cards = page.locator('[data-testid="column-queued"] .cards-ctx a')
  await expect(cards.first()).toBeVisible()
  const key = async () => decodeURIComponent((await cards.first().getAttribute('href')) ?? '').split('card:')[1]
  const first = await key()
  await cards.first().click({ button: 'right' })
  const menu = page.locator('[data-testid="card-context-menu"]')
  await expect(menu).toBeVisible()
  await expect(menu.locator('[role="menuitem"]')).toHaveText(['Open card', 'Open the lead chat', 'Send to another machine…', 'Move to archive', 'Delete card…'])
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(page.locator('[data-testid="card-drawer"]')).toHaveCount(0)
  await cards.first().click({ button: 'right' })
  await page.click('[data-testid="menu-archive"]')
  await expect(menu).toHaveCount(0)
  await expect.poll(key).not.toBe(first)
  const second = await key()
  await cards.first().click({ button: 'right' })
  await page.click('[data-testid="menu-open"]')
  await expect(page.locator('[data-testid="card-drawer"]')).toBeVisible()
  expect(await page.evaluate(() => decodeURIComponent(location.hash))).toContain(`card:${second}`)
  await app.close()
})
