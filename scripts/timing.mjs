import { _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { go, launch, ready, root } from './lib.mjs'
import { realEnv } from './real-shots.mjs'

const real = process.argv.includes('--real')
const extraEnv = real ? realEnv : {}

const budgets = { coldStartMs: 1500, inputP95Ms: 100, scrollMeanFps: 58, scrollMaxFrameMs: 50 }
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)]

async function coldRun() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-cold-'))
  const t0 = Date.now()
  const app = await electron.launch({ args: [root, `--user-data-dir=${userData}`], env: { ...process.env, FLAGSHIP_E2E: '1', FLAGSHIP_SOURCE: 'fake', ...extraEnv } })
  const page = await app.firstWindow()
  await page.waitForSelector('[data-testid=rail]')
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0)
  const r = await page.evaluate(() => ({
    fcp: performance.timeOrigin + performance.getEntriesByName('first-contentful-paint')[0].startTime,
    data: performance.timeOrigin + performance.now(),
  }))
  await page.waitForFunction(() => window.__flagship?.store.getState().connected === true)
  const dataAt = await page.evaluate(() => performance.timeOrigin + performance.now())
  await app.close()
  return { fcpMs: r.fcp - t0, dataMs: dataAt - t0 }
}

const cold = []
for (let i = 0; i < (real ? 2 : 5); i++) cold.push(await coldRun())
const coldMedian = median(cold.map((c) => c.fcpMs))

const { app, page } = await launch(extraEnv)
await page.waitForFunction(() => window.__flagship?.store.getState().connected === true, null, { timeout: 90000 })
await page.evaluate(() => {
  window.__lat = []
  window.__tag = ''
  for (const type of ['click', 'keydown']) {
    addEventListener(type, (e) => {
      const t0 = e.timeStamp
      const tag = window.__tag
      requestAnimationFrame(() => requestAnimationFrame(() => window.__lat.push({ tag, ms: performance.now() - t0 })))
    }, true)
  }
})
const tag = (t) => page.evaluate((x) => (window.__tag = x), t)
const N = 15
await go(page, real ? '#/projects' : '#/projects/ai-core')
for (let i = 0; i < N; i++) {
  await tag('rail')
  await page.getByTestId('rail-cards').click()
  await page.waitForTimeout(60)
  await page.getByTestId('rail-projects').click()
  await page.waitForTimeout(60)
}
if (!real) {
for (let i = 0; i < N; i++) {
  await tag('open-card')
  await page.getByTestId('running-AIC-409').click()
  await page.waitForTimeout(80)
  await tag('close-card')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(80)
}
await go(page, '#/dev/components')
for (let i = 0; i < N; i++) {
  await tag('open-menu')
  await page.getByTestId('gallery-menu-open').click()
  await page.waitForTimeout(80)
  await tag('close-menu')
  await page.keyboard.press('Escape')
  await page.mouse.click(700, 600)
  await page.waitForTimeout(80)
}
}
await go(page, real ? '#/projects' : '#/projects/ai-core')
for (let i = 0; i < N; i++) {
  await tag('chief-cmd-k')
  await page.keyboard.press('Meta+k')
  await page.waitForTimeout(100)
  await page.keyboard.press('Meta+k')
  await page.waitForTimeout(100)
}
const lat = await page.evaluate(() => window.__lat)
const groups = {}
for (const l of lat) (groups[l.tag] ??= []).push(l.ms)
const inputSummary = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { n: v.length, median: Math.round(median(v) * 10) / 10, p95: Math.round(pct(v, 95) * 10) / 10 }]))
const allMs = lat.map((l) => l.ms)
const inputP95 = pct(allMs, 95)

if (!real) await page.evaluate((n) => window.__flagship.send({ name: 'test.setScenario', args: { name: n } }), 'thousand-cards')
await go(page, '#/cards')
await page.waitForSelector('[data-testid=cards-scroll]')
await page.waitForTimeout(500)
const total = await page.evaluate(() => window.__flagship.store.getState().snap.cards && Object.keys(window.__flagship.store.getState().snap.cards).length)
const scrollOf = (testid) =>
  page.evaluate(
    (id) =>
      new Promise((resolve) => {
        const el = document.querySelector(`[data-testid=${id}]`)
        const frames = []
        let last = performance.now()
        const start = last
        const tick = (now) => {
          frames.push(now - last)
          last = now
          el.scrollTop += 80
          if (now - start < 3000) requestAnimationFrame(tick)
          else resolve({ frames, elapsed: now - start, scrolled: el.scrollTop })
        }
        requestAnimationFrame(tick)
      }),
    testid,
  )
const scroll = await scrollOf('cards-scroll')
let chatScroll = null
if (real) {
  const id = await page.evaluate(() => {
    const s = window.__flagship.store.getState().snap
    return Object.values(s.threads).sort((a, b) => Object.keys(s.messages[b.id] ?? {}).length - Object.keys(s.messages[a.id] ?? {}).length)[0]?.id
  })
  await go(page, `#/chat/${encodeURIComponent(id)}`)
  await page.waitForTimeout(800)
  await page.evaluate(() => (document.querySelector('[data-testid=message-list]').scrollTop = 0))
  chatScroll = await scrollOf('message-list')
}
const f = scroll.frames.slice(1)
const meanFps = (f.length / scroll.elapsed) * 1000
const stats = (r) => {
  const g = r.frames.slice(1)
  const fps = (g.length / r.elapsed) * 1000
  return { meanFps: Math.round(fps * 10) / 10, droppedFrames: g.filter((x) => x > 25).length, maxFrameMs: Math.round(Math.max(...g) * 10) / 10, pixelsScrolled: r.scrolled }
}
const result = {
  date: new Date().toISOString(),
  budgets,
  coldStart: { runsMs: cold.map((c) => Math.round(c.fcpMs)), dataReadyMs: cold.map((c) => Math.round(c.dataMs)), medianMs: Math.round(coldMedian), pass: coldMedian <= budgets.coldStartMs },
  inputToPaint: { samples: allMs.length, p95Ms: Math.round(inputP95 * 10) / 10, byAction: inputSummary, pass: inputP95 <= budgets.inputP95Ms },
  scroll: {
    cards: total,
    seconds: Math.round(scroll.elapsed) / 1000,
    pixelsScrolled: scroll.scrolled,
    meanFps: Math.round(meanFps * 10) / 10,
    droppedFrames: f.filter((x) => x > 25).length,
    maxFrameMs: Math.round(Math.max(...f) * 10) / 10,
    pass: meanFps >= budgets.scrollMeanFps && Math.max(...f) <= budgets.scrollMaxFrameMs,
  },
  ...(chatScroll ? { chatScroll: stats(chatScroll) } : {}),
  real,
}
fs.mkdirSync(path.join(root, 'out'), { recursive: true })
fs.writeFileSync(path.join(root, 'out', real ? 'timing-real.json' : 'timing.json'), JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
await app.close()
const ok = result.coldStart.pass && result.inputToPaint.pass && result.scroll.pass
if (!ok) {
  console.error('ERROR [timing-budget] a budget was missed, see out/timing.json')
  process.exit(1)
}
