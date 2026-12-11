import { execFileSync, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'
import { appName, appPath, feed, isGreater, parseVersion, releasesRepo, zipApp, zipName } from './release-lib.mjs'

const fail = (text) => {
  console.error(`ERROR: ${text}`)
  process.exit(1)
}
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts })
const out = (cmd, args) => execFileSync(cmd, args, { cwd: root }).toString()

const version = process.argv[2]
const publish = process.env.PUBLISH === '1'
const next = parseVersion(version)
if (!next) fail('usage: [PUBLISH=1] node scripts/release.mjs <major.minor.patch>')

const pkgFile = path.join(root, 'package.json')
const original = fs.readFileSync(pkgFile, 'utf8')
const current = parseVersion(JSON.parse(original).version)
const same = next.join('.') === current.join('.')
if (!same && !isGreater(next, current)) fail(`${version} is not greater than package.json's ${current.join('.')}`)
if (out('git', ['status', '--porcelain']).trim()) fail('the working tree is not clean; commit or stash first')
if (publish) {
  try {
    execFileSync('gh', ['repo', 'view', releasesRepo], { stdio: 'ignore' })
  } catch {
    fail(`create the public repo first: gh repo create ${releasesRepo} --public`)
  }
  const released = spawnSync('gh', ['release', 'view', `v${version}`, '--repo', releasesRepo], { stdio: 'ignore' }).status === 0
  if (released) fail(`v${version} is already published`)
}

const rewrite = (file, text) => fs.writeFileSync(file, text)
rewrite(pkgFile, original.replace(/("version": ")[^"]+"/, `$1${version}"`))
const lockFile = path.join(root, 'package-lock.json')
const lockOriginal = fs.existsSync(lockFile) ? fs.readFileSync(lockFile, 'utf8') : null
if (lockOriginal) {
  const lock = JSON.parse(lockOriginal)
  lock.version = version
  if (lock.packages?.['']) lock.packages[''].version = version
  rewrite(lockFile, `${JSON.stringify(lock, null, 2)}\n`)
}

const outDir = path.join(root, 'out', 'release')
const pkgDir = path.join(outDir, 'package')
try {
  fs.rmSync(outDir, { recursive: true, force: true })
  sh('npm', ['run', 'build'])
  sh('node', ['scripts/package.mjs'], { env: { ...process.env, SIGN: '1', NOTARIZE: '1', OUT_DIR: pkgDir } })
  const app = appPath(pkgDir)
  sh('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app])
  sh('spctl', ['-a', '-vv', app])
  sh('xcrun', ['stapler', 'validate', app])
} catch (e) {
  rewrite(pkgFile, original)
  if (lockOriginal) rewrite(lockFile, lockOriginal)
  fail(`release build failed: ${e.message}`)
}

const zip = path.join(outDir, zipName(version))
zipApp(appPath(pkgDir), zip)
const host = ['https', 'github.com'].join('://')
const base = process.env.FLAGSHIP_DOWNLOAD_BASE ?? [host, releasesRepo, 'releases', 'download', `v${version}`].join('/')
const feedFile = path.join(outDir, 'releases.json')
fs.writeFileSync(feedFile, `${JSON.stringify(feed(version, [base, zipName(version)].join('/')), null, 2)}\n`)
const sum = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex')
const sumFile = `${zip}.sha256`
fs.writeFileSync(sumFile, `${sum}  ${zipName(version)}\n`)
console.log(`${appName} ${version} signed and notarized\n  ${zip}\n  ${feedFile}\n  ${sumFile}\ncommit package.json${lockOriginal ? ' and package-lock.json' : ''} with this release`)

if (!publish) process.exit(0)
sh('gh', [
  'release', 'create', `v${version}`, '--repo', releasesRepo, '--title', `${appName} ${version}`,
  '--notes', `Download ${zipName(version)}, unzip, move ${appName}.app to Applications. Installed copies update themselves.`,
  zip, feedFile, sumFile,
])
console.log(`published ${[host, releasesRepo, 'releases', 'tag', `v${version}`].join('/')}`)
