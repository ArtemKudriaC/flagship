import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'

const asr = path.join(root, 'native', 'asr')
execFileSync('cargo', ['build', '--release'], { cwd: asr, stdio: 'inherit', env: { ...process.env, PATH: `/opt/homebrew/bin:${process.env.PATH}` } })
const stage = path.join(root, 'out', 'voice')
fs.rmSync(stage, { recursive: true, force: true })
fs.mkdirSync(stage, { recursive: true })
fs.copyFileSync(path.join(asr, 'target', 'release', 'flagship-asr'), path.join(stage, 'flagship-asr'))

const keep = ['out/main', 'out/preload', 'out/renderer', 'fixtures', 'package.json']
const paths = await packager({
  dir: root,
  out: path.join(root, 'out', 'package'),
  name: 'Flagship',
  platform: 'darwin',
  arch: 'arm64',
  overwrite: true,
  extraResource: [stage],
  extendInfo: { NSMicrophoneUsageDescription: 'Flagship uses the microphone to turn your speech into text on this Mac. Nothing is uploaded.' },
  prune: true,
  ignore: (file) => {
    if (!file) return false
    const f = file.slice(1)
    return !keep.some((k) => f === k || f.startsWith(`${k}/`) || k.startsWith(`${f}/`))
  },
})
console.log(`packaged: ${paths.join(', ')}`)
