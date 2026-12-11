import { _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function launch(env = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-ud-'))
  const app = await electron.launch({
    args: [root, `--user-data-dir=${userData}`],
    env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake', ...env },
  })
  const page = await app.firstWindow()
  await page.waitForSelector('[data-testid=app]')
  return { app, page, userData }
}

export async function ready(page) {
  await page.waitForFunction(() => window.__flagship?.store.getState().connected === true, null, { timeout: 15000 })
}

export async function go(page, hash) {
  await page.evaluate((h) => {
    location.hash = h
  }, hash)
  await page.waitForTimeout(60)
}
