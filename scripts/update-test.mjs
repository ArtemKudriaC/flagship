import { _electron as electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { root } from './lib.mjs'
import { appPath, feed, isGreater, parseVersion, zipApp } from './release-lib.mjs'

const work = path.join(root, 'out', 'update-test')
const a = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const [x, y, z] = parseVersion(a)
const b = `${x}.${y}.${z + 1}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
const plist = (app) => execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(app, 'Contents', 'Info.plist')]).toString().trim()
const exe = (app) => path.join(app, 'Contents', 'MacOS', 'Flagship')
const pids = (app) => {
  try {
    return execFileSync('pgrep', ['-f', exe(app)]).toString().split('\n').filter(Boolean).map(Number)
  } catch {
    return []
  }
}
const failures = []
const check = (ok, text) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${text}`)
  if (!ok) failures.push(text)
}

fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(work, { recursive: true })
run('npm', ['run', 'build'])
run('node', ['scripts/package.mjs'], { SIGN: '1', OUT_DIR: path.join(work, 'pkg-a'), APP_VERSION: a })
run('node', ['scripts/package.mjs'], { SIGN: '1', OUT_DIR: path.join(work, 'pkg-b'), APP_VERSION: b })
const appA = appPath(path.join(work, 'pkg-a'))
const appB = appPath(path.join(work, 'pkg-b'))
const appBad = path.join(work, 'bad', 'Flagship.app')
fs.mkdirSync(path.dirname(appBad), { recursive: true })
execFileSync('ditto', [appB, appBad])
execFileSync('codesign', ['--force', '--deep', '--sign', '-', appBad])

const serve = path.join(work, 'serve')
fs.mkdirSync(path.join(serve, 'ok'), { recursive: true })
fs.mkdirSync(path.join(serve, 'bad'), { recursive: true })
const server = http.createServer((req, res) => {
  const file = path.join(serve, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(serve) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-type': file.endsWith('.json') ? 'application/json' : 'application/zip' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
for (const [dir, app] of [['ok', appB], ['bad', appBad]]) {
  zipApp(app, path.join(serve, dir, 'update.zip'))
  fs.writeFileSync(path.join(serve, dir, 'releases.json'), JSON.stringify(feed(b, `${base}/${dir}/update.zip`), null, 2))
}

async function launch(app, dir) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-ud-'))
  const electronApp = await electron.launch({
    executablePath: exe(app),
    args: [`--user-data-dir=${userData}`],
    env: { ...process.env, FLAGSHIP_SOURCE: 'fake', FLAGSHIP_E2E: '', FLAGSHIP_UPDATE_TEST: '1', FLAGSHIP_UPDATE_FEED: dir ? `${base}/${dir}/releases.json` : '' },
  })
  const page = await electronApp.firstWindow()
  await page.waitForFunction(() => window.flagship?.updates)
  return { electronApp, page }
}

const state = (page) => page.evaluate(() => window.flagship.updates.state())

async function until(page, want, ms) {
  const end = Date.now() + ms
  let s = await state(page)
  while (!want.includes(s.status) && Date.now() < end) {
    await sleep(500)
    s = await state(page)
  }
  return s
}

const okApp = path.join(work, 'run-ok', 'Flagship.app')
fs.mkdirSync(path.dirname(okApp), { recursive: true })
execFileSync('ditto', [appA, okApp])
const dirBefore = fs.existsSync(path.join(os.homedir(), 'Library', 'Application Support', 'Flagship'))

console.log(`positive case: ${a} to ${b}`)
{
  const { electronApp, page } = await launch(okApp, 'ok')
  const first = await state(page)
  check(first.version === a, `app A reports version ${first.version}`)
  await page.evaluate(() => window.flagship.updates.check())
  const s = await until(page, ['ready', 'error'], 120000)
  check(s.status === 'ready' && s.next === b, `check reaches ready for ${b} (status ${s.status}, next ${s.next}, error ${s.error ?? 'none'})`)
  const oldPid = electronApp.process().pid
  await page.evaluate(() => window.flagship.updates.install()).catch(() => undefined)
  for (let i = 0; i < 120 && plist(okApp) !== b; i++) await sleep(500)
  check(plist(okApp) === b, `installed bundle version is ${plist(okApp)}`)
  let again = []
  for (let i = 0; i < 60 && !again.length; i++) {
    await sleep(500)
    again = pids(okApp).filter((p) => p !== oldPid)
  }
  check(again.length > 0, 'the app relaunched by itself')
  for (const p of again) process.kill(p, 'SIGKILL')
  await sleep(1500)
  try {
    execFileSync('codesign', ['--verify', '--deep', '--strict', okApp])
    check(true, 'updated app passes codesign --verify --deep --strict')
  } catch {
    check(false, 'updated app passes codesign --verify')
  }
  const second = await launch(okApp, '')
  const v = await state(second.page)
  check(v.version === b, `relaunched app reports version ${v.version}`)
  await second.electronApp.close().catch(() => undefined)
}

console.log('negative case: ad hoc signed update')
{
  const badRun = path.join(work, 'run-bad', 'Flagship.app')
  fs.mkdirSync(path.dirname(badRun), { recursive: true })
  execFileSync('ditto', [appA, badRun])
  const { electronApp, page } = await launch(badRun, 'bad')
  await page.evaluate(() => window.flagship.updates.check())
  const s = await until(page, ['ready', 'error', 'none'], 120000)
  check(s.status === 'error', `ad hoc update is refused (status ${s.status}, error: ${s.error ?? 'none'})`)
  check(plist(badRun) === a, `bundle stays at ${plist(badRun)}`)
  await electronApp.close().catch(() => undefined)
}

server.close()
if (!dirBefore) fs.rmSync(path.join(os.homedir(), 'Library', 'Application Support', 'Flagship'), { recursive: true, force: true })
console.log(failures.length ? `FAILED: ${failures.length}` : 'update test passed')
process.exit(failures.length ? 1 : 0)
