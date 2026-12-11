import { _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { boardsDir, renderBoard } from './board-render.mjs'
import { go, launch, ready, root } from './lib.mjs'

const out = path.join(root, 'out')
for (const d of ['boards', 'compare', 'screens', 'tmp']) fs.mkdirSync(path.join(out, d), { recursive: true })

const canvas = JSON.parse(fs.readFileSync(path.join(boardsDir, 'canvas.json'), 'utf8'))
const all = canvas.order.map((f) => f.replace('.dc.html', ''))
const only = process.argv.slice(2)
const names = only.length ? only : all

const specs = {}
for (const area of ['projects', 'cards', 'inbox-chat', 'team', 'chief', 'rest']) {
  const mod = await import(`../src/renderer/areas/${area}/boards.ts`)
  for (const b of mod.boards) specs[b.board] = b
}

const host = await electron.launch({ args: [path.join(root, 'scripts', 'board-host.cjs')] })
const hostPage = await host.firstWindow()
const mine = await launch()
await ready(mine.page)

const report = {}
for (const name of names) {
  const html = path.join(out, 'tmp', `${name}.html`)
  fs.writeFileSync(html, renderBoard(name))
  await hostPage.goto(`file://${html}`)
  await hostPage.waitForTimeout(250)
  const boardPng = path.join(out, 'boards', `${name}.png`)
  await hostPage.screenshot({ path: boardPng, scale: 'css', clip: { x: 0, y: 0, width: 1440, height: 900 } })
  const spec = specs[name]
  if (!spec) {
    report[name] = { diffPercent: null, note: 'no BoardSpec yet' }
    continue
  }
  if (spec.scenario) await mine.page.evaluate((n) => window.__flagship.send({ name: 'test.setScenario', args: { name: n } }), spec.scenario)
  await go(mine.page, spec.route)
  await mine.page.waitForTimeout(350)
  const appPng = path.join(out, 'screens', `${name}.png`)
  await mine.page.screenshot({ path: appPng, scale: 'css' })
  const a = fs.readFileSync(boardPng).toString('base64')
  const b = fs.readFileSync(appPng).toString('base64')
  const res = await hostPage.evaluate(async ([x, y]) => {
    const load = (d) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = `data:image/png;base64,${d}` })
    const [ia, ib] = await Promise.all([load(x), load(y)])
    const w = 1440
    const h = 900
    const c = document.createElement('canvas')
    c.width = w * 2 + 8
    c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })
    g.fillStyle = '#888'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(ia, 0, 0, w, h)
    g.drawImage(ib, w + 8, 0, w, h)
    const pa = g.getImageData(0, 0, w, h).data
    const pb = g.getImageData(w + 8, 0, w, h).data
    let diff = 0
    for (let i = 0; i < pa.length; i += 4) {
      if (Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]) > 48) diff++
    }
    return { pct: (diff / (w * h)) * 100, png: c.toDataURL('image/png').split(',')[1] }
  }, [a, b])
  fs.writeFileSync(path.join(out, 'compare', `${name}.png`), Buffer.from(res.png, 'base64'))
  report[name] = { diffPercent: Math.round(res.pct * 100) / 100 }
  console.log(`${name}: ${report[name].diffPercent}% of pixels differ`)
}
fs.writeFileSync(path.join(out, 'compare.json'), JSON.stringify(report, null, 2))
await mine.app.close()
await host.close()
console.log(`rendered ${names.length} boards, wrote out/compare.json`)
