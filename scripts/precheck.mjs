import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { go, launch, ready, root } from './lib.mjs'

const aiCore = process.env.FLAGSHIP_AICORE || path.resolve(root, '..', 'ai-core')
const tool = path.join(aiCore, 'bin', 'design-precheck.mjs')
const source = fs.readFileSync(tool, 'utf8')
const from = source.indexOf('function pcDump')
const to = source.indexOf('// ---- the checks')
if (from < 0 || to < 0) throw new Error('design-precheck.mjs changed shape: pcDump not found')
const pcDump = source.slice(from, to)

const specs = {}
for (const area of ['projects', 'cards', 'inbox-chat', 'team', 'chief', 'rest']) {
  const mod = await import(`../src/renderer/areas/${area}/boards.ts`)
  for (const b of mod.boards) specs[b.board] = b
}

const out = path.join(root, 'out', 'precheck')
fs.mkdirSync(out, { recursive: true })
const { app, page } = await launch()
await ready(page)

const report = {}
for (const [name, spec] of Object.entries(specs)) {
  if (name.includes('+')) continue
  await page.evaluate((n) => window.__flagship.send({ name: 'test.setScenario', args: { name: n } }), spec.scenario ?? 'base')
  await go(page, '#/')
  await go(page, spec.route)
  await page.waitForTimeout(300)
  const dump = await page.evaluate(`(${pcDump})(1440, 900)`)
  const file = path.join(out, `${name}.json`)
  fs.writeFileSync(file, JSON.stringify({ url: spec.route, viewport: '1440x900', ...dump }, null, 1))
  let text = ''
  try {
    text = execFileSync('node', [tool, 'check', file], { encoding: 'utf8' })
  } catch (e) {
    text = String(e.stdout || e.message)
  }
  const lines = text.trim().split('\n')
  report[name] = { clean: lines.at(-1) === 'precheck: clean', defects: lines.filter((l) => l.startsWith('[defect]')) }
}
await app.close()

fs.writeFileSync(path.join(root, 'out', 'precheck.json'), JSON.stringify(report, null, 2))
const bad = Object.entries(report).filter(([, r]) => !r.clean)
console.log(`precheck: ${Object.keys(report).length - bad.length} of ${Object.keys(report).length} screens clean`)
for (const [name, r] of bad) console.log(name, r.defects.join(' | '))
process.exit(bad.length ? 1 : 0)
