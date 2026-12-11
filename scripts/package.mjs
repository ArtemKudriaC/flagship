import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'
import { appPath, zipApp } from './release-lib.mjs'

const sign = process.env.SIGN === '1'
const notarize = process.env.NOTARIZE === '1'
if (notarize && !sign) {
  console.error('ERROR: NOTARIZE=1 needs SIGN=1.')
  process.exit(1)
}
const outDir = path.resolve(process.env.OUT_DIR ?? path.join(root, 'out', 'package'))
const version = process.env.APP_VERSION ?? JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const identity = process.env.SIGN_IDENTITY ?? 'Developer ID Application: Artem Kudria (NTD4L9VHS7)'
const profile = process.env.NOTARY_PROFILE ?? 'cue-notary'

const asr = path.join(root, 'native', 'asr')
execFileSync('cargo', ['build', '--release'], { cwd: asr, stdio: 'inherit', env: { ...process.env, PATH: `/opt/homebrew/bin:${process.env.PATH}` } })
const stage = path.join(root, 'out', 'voice')
fs.rmSync(stage, { recursive: true, force: true })
fs.mkdirSync(stage, { recursive: true })
fs.copyFileSync(path.join(asr, 'target', 'release', 'flagship-asr'), path.join(stage, 'flagship-asr'))

const keep = ['out/main', 'out/preload', 'out/renderer', 'package.json']
const entitlements = path.join(root, 'build', 'entitlements.mac.plist')
const paths = await packager({
  dir: root,
  out: outDir,
  name: 'Flagship',
  icon: path.join(root, 'build', 'icon', 'Flagship.icns'),
  platform: 'darwin',
  arch: 'arm64',
  overwrite: true,
  appVersion: version,
  appBundleId: 'dev.artemkudria.flagship',
  appCategoryType: 'public.app-category.developer-tools',
  extraResource: [stage],
  extendInfo: { NSMicrophoneUsageDescription: 'Flagship uses the microphone to turn your speech into text on this Mac. Nothing is uploaded.' },
  prune: true,
  afterCopy: [
    ({ buildPath }) => {
      const file = path.join(buildPath, 'package.json')
      const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
      fs.writeFileSync(file, JSON.stringify({ ...pkg, version }, null, 2))
    },
  ],
  osxSign: sign ? { identity, optionsForFile: () => ({ hardenedRuntime: true, entitlements }) } : undefined,
  ignore: (file) => {
    if (!file) return false
    const f = file.slice(1)
    return !keep.some((k) => f === k || f.startsWith(`${k}/`) || k.startsWith(`${f}/`))
  },
})
const app = appPath(outDir)

if (notarize) {
  const submit = path.join(outDir, 'notarize-submit.zip')
  zipApp(app, submit)
  execFileSync('xcrun', ['notarytool', 'submit', submit, '--keychain-profile', profile, '--wait'], { stdio: 'inherit' })
  fs.rmSync(submit)
  execFileSync('xcrun', ['stapler', 'staple', app], { stdio: 'inherit' })
}
console.log(`packaged: ${paths.join(', ')}${sign ? ' (signed)' : ''}${notarize ? ' (notarized)' : ''}`)
