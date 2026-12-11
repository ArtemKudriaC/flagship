import fs from 'node:fs'
import path from 'node:path'
import { go, launch, ready, root } from './lib.mjs'

const areas = ['projects', 'cards', 'inbox-chat', 'team', 'chief', 'rest']
const specs = []
for (const a of areas) specs.push(...(await import(`../src/renderer/areas/${a}/boards.ts`)).boards)
const only = process.env.BOARDS?.split(',')
const selected = specs.filter((s) => !only || only.includes(s.board))

const selector = [
  'button', 'a[href]', 'summary', '[role=button]', '[role=tab]', '[role=menuitem]', '[role=option]', '[role=switch]', '[role=link]',
  '[role=row][tabindex]', 'input[type=checkbox]', 'input[type=radio]', '[draggable=true]', '[tabindex]:not([tabindex="-1"])',
].join(',')

const collect = (args) => {
  const { sel, ids } = args
  const seen = new Set()
  const nodes = []
  const add = (el) => {
    if (!seen.has(el)) {
      seen.add(el)
      nodes.push(el)
    }
  }
  document.querySelectorAll(sel).forEach(add)
  for (const id of ids) document.querySelectorAll(`[data-testid="${id}"]`).forEach(add)
  const out = []
  nodes.forEach((el) => {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[disabled]')) return
    if (el.closest('.rail__lights') || el.matches('.popover')) return
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') return
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return
    const i = out.length
    el.setAttribute('data-hover-audit', String(i))
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
    out.push({ i, name: el.getAttribute('data-testid') || `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}` })
  })
  return out
}

const prepare = (i) => {
  const el = document.querySelector(`[data-hover-audit="${i}"]`)
  if (!el) return null
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const r = el.getBoundingClientRect()
  const x = Math.min(Math.max(r.left + r.width / 2, r.left + 1), innerWidth - 1)
  const y = Math.min(Math.max(r.top + r.height / 2, r.top + 1), innerHeight - 1)
  const hit = document.elementFromPoint(x, y)
  const reach = !!hit && (el === hit || el.contains(hit) || hit.contains(el))
  return { x, y, reach }
}

const measure = ({ i, anc }) => {
  const el = document.querySelector(`[data-hover-audit="${i}"]`)
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
  }
  const over = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1,
  })
  const bgOf = (node) => {
    const stack = []
    for (let n = node; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor)
      if (c && c.a > 0) {
        stack.push(c)
        if (c.a >= 1) break
      }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 }
    for (let k = stack.length - 1; k >= 0; k--) base = over(stack[k], base)
    return base
  }
  const lum = (c) => {
    const f = (v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  }
  const all = [el, ...Array.from(el.querySelectorAll('*')).slice(0, 40)]
  const around = []
  if (anc) for (let n = el.parentElement, d = 0; n && d < 2; n = n.parentElement, d++) around.push(n)
  const extra = around.map((n) => {
    const cs = getComputedStyle(n)
    return [cs.backgroundColor, cs.color, cs.boxShadow, cs.opacity].join('|')
  })
  const sig = []
  const contrast = []
  all.forEach((n, k) => {
    const cs = getComputedStyle(n)
    sig.push([cs.backgroundColor, cs.color, cs.boxShadow, cs.opacity, cs.textDecorationLine, cs.outlineStyle + cs.outlineColor, cs.fill, cs.stroke].join('|'))
    const ownText = Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())
    const isIcon = n.tagName.toLowerCase() === 'svg'
    if (ownText || isIcon) {
      const fg = parse(cs.color)
      if (!fg) return
      const bg = bgOf(n)
      const op = Number(cs.opacity)
      const fgc = over({ ...fg, a: fg.a * op }, bg)
      contrast.push({ k, icon: isIcon && !ownText, ratio: ratio(fgc, bg), label: n.tagName.toLowerCase() + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/)[0] : '') })
    }
  })
  return { sig: [...sig, ...extra], contrast }
}

const failsMin = (c) => c.ratio < (c.icon ? 3 : 4.5)

const anc = process.env.AUDIT_ANCESTORS !== '0'
const { app, page } = await launch()
await ready(page)

const report = { boards: {}, totals: { elements: 0, noHover: 0, contrastFailures: 0, unreachable: 0 } }

for (const spec of selected) {
  await page.evaluate((n) => window.__flagship.send({ name: 'test.setScenario', args: { name: n } }), spec.scenario ?? 'base')
  await go(page, '#/')
  await go(page, spec.route)
  await page.waitForSelector('[data-testid=app]')
  await page.waitForTimeout(150)
  await page.mouse.move(1, 1)
  const ids = spec.controls.map((c) => c.testid)
  const items = await page.evaluate(collect, { sel: selector, ids })
  const entry = { route: spec.route, elements: items.length, noHover: [], contrast: [], unreachable: [] }
  for (const it of items) {
    const p = await page.evaluate(prepare, it.i)
    if (!p) continue
    if (!p.reach) {
      entry.unreachable.push(it.name)
      continue
    }
    await page.mouse.move(1, 1)
    await page.waitForTimeout(130)
    const before = await page.evaluate(measure, { i: it.i, anc })
    await page.mouse.move(p.x, p.y)
    await page.waitForTimeout(150)
    const after = await page.evaluate(measure, { i: it.i, anc })
    if (!before || !after) continue
    const changed = after.sig.some((s, k) => s !== before.sig[k])
    if (!changed) entry.noHover.push(it.name)
    after.contrast.forEach((c, k) => {
      const b = before.contrast[k]
      if (failsMin(c) && (!b || b.ratio >= (c.icon ? 3 : 4.5) || c.ratio < b.ratio - 0.05)) entry.contrast.push({ el: it.name, part: c.label, before: b ? +b.ratio.toFixed(2) : null, after: +c.ratio.toFixed(2) })
    })
  }
  await page.mouse.move(1, 1)
  report.boards[spec.board] = entry
  report.totals.elements += entry.elements
  report.totals.noHover += entry.noHover.length
  report.totals.contrastFailures += entry.contrast.length
  report.totals.unreachable += entry.unreachable.length
}

fs.mkdirSync(path.join(root, 'out'), { recursive: true })
fs.writeFileSync(path.join(root, 'out', 'hover-audit.json'), JSON.stringify(report, null, 2))
for (const [b, e] of Object.entries(report.boards)) {
  if (e.noHover.length || e.contrast.length) console.log(`${b}: ${e.noHover.length} without hover, ${e.contrast.length} contrast; ${[...new Set(e.noHover)].slice(0, 12).join(', ')}`)
}
console.log(JSON.stringify(report.totals))
await app.close()
process.exit(report.totals.noHover || report.totals.contrastFailures ? 1 : 0)
