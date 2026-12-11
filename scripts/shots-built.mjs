import fs from 'node:fs'
import path from 'node:path'
import { go, launch, ready } from './lib.mjs'

const out = process.argv[2]
fs.mkdirSync(out, { recursive: true })
const { app, page } = await launch()
await ready(page)
const scenario = (name) => page.evaluate((n) => window.__flagship.send({ name: 'test.setScenario', args: { name: n } }), name)
const shot = async (name) => {
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(out, `${name}.png`), scale: 'css' })
  console.log(name)
}
const open = async (sc, hash) => {
  await scenario(sc)
  await go(page, '#/')
  await go(page, hash)
  await page.waitForTimeout(400)
}
const into = (id) => page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`)?.scrollIntoView({ block: 'start' }), id)

await open('rest-settings', '#/settings')
await into('chief-goals-block')
await page.evaluate(() => document.querySelector('.rpage')?.scrollBy(0, -70))
await shot('SettingsChief')
await into('projects-section')
await shot('SettingsProjectsVoice')
await open('rest-remote-unpaired', '#/settings')
await into('remote-section')
await shot('SettingsRemote')
await open('rest-remote-offline', '#/projects')
await shot('RemoteOffline')
await open('chat', process.argv[3])
await shot('ChatComposer')
const list = page.locator('.ic-msgs').first()
if (await list.count()) {
  const box = await list.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -400)
  await shot('ChatJump')
}
await open('rest-settings', '#/team?menu=jira-project')
await shot('JiraProjectFilter')
await open('ask-open', '#/projects/ai-core?tab=plan&o=chief-chat&c=friday-release')
await shot('ChiefDrawer')
await open('lead-stopped', '#/cards?o=card:SQ-226')
await shot('CardLeadStopped')
await app.close()
