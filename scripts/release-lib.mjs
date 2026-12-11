import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const appName = 'Flagship'
export const releasesRepo = 'ArtemKudriaC/flagship-releases'

export const zipName = (version) => `${appName}-${version}-arm64-mac.zip`

export function appPath(outDir) {
  return path.join(outDir, `${appName}-darwin-arm64`, `${appName}.app`)
}

export function zipApp(app, zip) {
  fs.rmSync(zip, { force: true })
  execFileSync('ditto', ['-c', '-k', '--keepParent', app, zip])
}

export function feed(version, zipUrl, date = new Date()) {
  return {
    currentRelease: version,
    releases: [{ version, updateTo: { version, pub_date: date.toISOString(), notes: '', name: version, url: zipUrl } }],
  }
}

export function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '')
  return m ? m.slice(1).map(Number) : null
}

export function isGreater(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
