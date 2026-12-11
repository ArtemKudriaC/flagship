import { _electron as electron, expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('resting the pointer on the battery shows the limits, leaving hides them', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-limits-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userData}`], env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake' } })
  const page = await app.firstWindow()
  await page.waitForSelector('[data-testid="rail"]')
  await page.evaluate(() => { location.hash = '#/cards?v=board' })
  const pop = page.locator('[data-testid="popover"]')
  await expect(pop).toHaveCount(0)
  await page.hover('[data-testid="rail-limits"]')
  await expect(pop).toBeVisible()
  await expect(pop).toContainText('Limits')
  expect(await page.evaluate(() => location.hash)).toContain('/cards')
  const box = (await pop.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
  await page.waitForTimeout(500)
  await expect(pop).toBeVisible()
  await page.mouse.move(700, 300, { steps: 4 })
  await expect(pop).toHaveCount(0)
  expect(await page.evaluate(() => location.hash)).not.toContain('o=limits')
  await page.click('[data-testid="rail-limits"]')
  await page.mouse.move(700, 300)
  await page.waitForTimeout(500)
  await expect(pop).toBeVisible()
  await page.keyboard.press('Escape')
  const tip = page.locator('[data-testid="rail-chief-tip"]')
  await expect(tip).toHaveCSS('opacity', '0')
  await page.hover('[data-testid="rail-chief"]')
  await expect(tip).toHaveCSS('opacity', '1')
  await expect(tip).toContainText('⌘K')
  await page.screenshot({ path: path.join('out', 'rail-chief-tip.png'), clip: { x: 0, y: 60, width: 320, height: 200 } })
  await app.close()
})
