import fs from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'

const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`)

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? (['node_modules', 'out', '.git'].includes(e.name) ? [] : walk(p)) : [p]
  })

const files = walk(root).filter((f) => /\.(ts|tsx|css|mjs|cjs|md|json|html)$/.test(f) && !f.endsWith('package-lock.json'))
const problems = []
const rel = (f) => path.relative(root, f)

for (const f of files) {
  const text = fs.readFileSync(f, 'utf8')
  const r = rel(f)
  if (dashes.test(text)) problems.push(`ERROR [long-dash] ${r}\nFIX: replace long dashes with a comma, colon or hyphen.`)
  if (r.startsWith('src/renderer/') && !r.endsWith('tokens.css') && /\.(tsx?|css)$/.test(r)) {
    const m = text.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/)
    if (m) problems.push(`ERROR [colour-literal] ${r}: ${m[0]}\nFIX: use a CSS variable from src/renderer/tokens.css (add a token there if one is missing).`)
  }
  if ((r.startsWith('src/renderer/') || r.startsWith('src/main/') || r.startsWith('src/preload/')) && /\.tsx?$/.test(r)) {
    const m = text.match(/from ['"](node:)?(fs|child_process|net|http|https)['"]|\bfetch\(|XMLHttpRequest|\bspawn\(|\bexecFile\(/)
    if (m) problems.push(`ERROR [no-io-outside-data] ${r}: ${m[0]}\nFIX: move disk, process and network work into src/data/ and call it through a Command.`)
  }
}

if (problems.length) {
  console.error(problems.join('\n\n'))
  process.exit(1)
}
console.log(`lint: clean (${files.length} files)`)
