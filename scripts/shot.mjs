import fs from 'node:fs'
import path from 'node:path'
import { go, launch, ready, root } from './lib.mjs'

const [route = '#/projects/ai-core', out = path.join(root, 'out', 'shot.png')] = process.argv.slice(2)
const { app, page } = await launch()
await ready(page)
await go(page, route)
await page.waitForTimeout(400)
fs.mkdirSync(path.dirname(out), { recursive: true })
const size = await page.evaluate(() => [innerWidth, innerHeight])
await page.screenshot({ path: out })
console.log(`saved ${out} at ${size.join('x')}`)
await app.close()
