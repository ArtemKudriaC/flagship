import fs from 'node:fs'
import path from 'node:path'
import { go, launch, root } from './lib.mjs'

function findCore() {
  for (let dir = path.dirname(root); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const c = path.join(dir, 'ai-core')
    if (fs.existsSync(path.join(c, '.claude', 'squad'))) return c
  }
  return path.resolve(root, '..', 'ai-core')
}

export const realEnv = { FLAGSHIP_SOURCE: 'squad', FLAGSHIP_READONLY: '1', SQUAD_ROOT: process.env.SQUAD_ROOT ?? findCore() }

const out = path.join(root, 'out', 'real')
const SIZES = [
  ['', 1440, 900],
  ['-min', 1180, 760],
]
const enc = encodeURIComponent
const longest = (list, text) => [...list].sort((a, b) => text(b).length - text(a).length)[0]

async function plan(page) {
  return page.evaluate(() => {
    const s = window.__flagship.store.getState().snap
    return {
      projects: Object.values(s.projects).filter((p) => !p.archived).map((p) => p.id),
      cards: Object.values(s.cards).map((c) => ({ key: c.key, state: c.state, title: c.title })),
      asks: Object.values(s.asks).map((a) => ({ id: a.id, kind: a.kind, text: a.title ?? '' })),
      threads: Object.values(s.threads).map((t) => ({ id: t.id, kind: t.kind, n: Object.keys(s.messages[t.id] ?? {}).length })),
    }
  })
}

export function routes(p) {
  const list = []
  const add = (name, hash) => list.push([name, hash])
  add('projects', '#/projects')
  for (const id of p.projects) {
    add(`project-${id}-plan`, `#/projects/${enc(id)}?tab=plan`)
    add(`project-${id}-deps`, `#/projects/${enc(id)}?tab=deps`)
  }
  if (p.projects[0]) add(`lead-settings-${p.projects[0]}`, `#/projects/${enc(p.projects[0])}/settings`)
  add('cards-board', '#/cards')
  add('cards-overview', '#/cards?view=overview')
  add('cards-done', '#/cards?done=1')
  for (const state of ['queued', 'running', 'checks', 'waiting', 'review', 'failed', 'done', 'held']) {
    const c = longest(p.cards.filter((x) => x.state === state), (x) => x.key + x.title)
    if (c) add(`card-${state}`, `#/cards?o=card:${enc(c.key)}${state === 'done' ? '&done=1' : ''}`)
  }
  add('inbox', '#/inbox')
  for (const kind of ['question', 'approve', 'stuck', 'failure', 'secret']) {
    const a = longest(p.asks.filter((x) => x.kind === kind), (x) => x.text)
    if (a) add(`inbox-${kind}`, `#/inbox?ask=${enc(a.id)}`)
  }
  add('chat', '#/chat')
  const lead = [...p.threads.filter((t) => t.kind === 'lead')].sort((a, b) => b.n - a.n)[0]
  const group = [...p.threads.filter((t) => t.kind === 'group')].sort((a, b) => b.n - a.n)[0]
  const topic = [...p.threads.filter((t) => t.kind === 'topic')].sort((a, b) => b.n - a.n)[0]
  for (const [name, t] of [['lead', lead], ['group', group], ['topic', topic]]) if (t) add(`chat-${name}`, `#/chat/${enc(t.id)}`)
  add('team', '#/team')
  add('team-mrs', '#/team/mrs')
  add('chief-palette', '#/projects?o=chief')
  add('chief-drawer', '#/projects?o=chief-chat')
  for (const r of ['settings', 'limits', 'improve', 'archive', 'welcome']) add(r, `#/${r}`)
  return list
}

async function resize(app, w, h) {
  await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setContentSize(a, b), [w, h])
}

export async function openReal() {
  const t0 = Date.now()
  const session = await launch(realEnv)
  const errors = []
  session.page.on('console', (m) => {
    if (m.type() === 'error') errors.push({ type: 'console', text: m.text().slice(0, 300), url: session.page.url().split('#')[1] ?? '' })
  })
  session.page.on('pageerror', (e) => errors.push({ type: 'pageerror', text: String(e.message).slice(0, 300), url: session.page.url().split('#')[1] ?? '' }))
  await session.page.waitForFunction(() => window.__flagship?.store.getState().connected === true, null, { timeout: 90000 })
  await session.page.waitForTimeout(7000)
  return { ...session, errors, startMs: Date.now() - t0 }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.mkdirSync(out, { recursive: true })
  const { app, page, errors } = await openReal()
  const p = await plan(page)
  const list = routes(p)
  const shots = []
  for (const [suffix, w, h] of SIZES) {
    await resize(app, w, h)
    for (const [name, hash] of list) {
      await go(page, hash)
      await page.waitForTimeout(500)
      const file = `${name}${suffix}.png`
      await page.screenshot({ path: path.join(out, file) })
      const m = await page.evaluate(() => ({
        scrollX: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth,
        bad: /\b(undefined|null|NaN|Invalid Date)\b/.test(document.body.innerText),
      }))
      shots.push({ file, hash, size: `${w}x${h}`, ...m })
    }
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ errors, shots }, null, 2))
  console.log(`${shots.length} shots, ${errors.length} errors, ${shots.filter((s) => s.scrollX).length} with horizontal overflow, ${shots.filter((s) => s.bad).length} with undefined/null/NaN text`)
  await app.close()
}
