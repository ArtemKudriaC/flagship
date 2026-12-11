import { packager } from '@electron/packager'
import path from 'node:path'
import { root } from './lib.mjs'

const keep = ['out/main', 'out/preload', 'out/renderer', 'fixtures', 'package.json']
const paths = await packager({
  dir: root,
  out: path.join(root, 'out', 'package'),
  name: 'Flagship',
  platform: 'darwin',
  arch: 'arm64',
  overwrite: true,
  extendInfo: { NSMicrophoneUsageDescription: 'Flagship uses the microphone to turn your speech into text on this Mac. Nothing is uploaded.' },
  prune: true,
  ignore: (file) => {
    if (!file) return false
    const f = file.slice(1)
    return !keep.some((k) => f === k || f.startsWith(`${k}/`) || k.startsWith(`${f}/`))
  },
})
console.log(`packaged: ${paths.join(', ')}`)
