import fs from 'node:fs'
import path from 'node:path'

const cache = new Map<string, { path: string; tests: string }>()

const testsIn = (dir: string): string => {
  const has = (f: string) => fs.existsSync(path.join(dir, f))
  try {
    if (has('package.json') && JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts?.test) return 'npm test'
  } catch {
    return ''
  }
  return has('Cargo.toml') ? 'cargo test' : has('go.mod') ? 'go test ./...' : has('pyproject.toml') ? 'pytest' : ''
}

export function projectFolder(root: string, project: string): { path: string; tests: string } {
  const known = cache.get(`${root}/${project}`)
  if (known) return known
  let found = { path: '', tests: '' }
  try {
    const text = fs.readFileSync(path.join(root, '.claude', 'squad', project, 'SQUAD.md'), 'utf8')
    const repo = text.match(/^repos:\s*([^,\s]+)/m)?.[1]
    const dir = repo ? path.join(path.dirname(root), repo) : ''
    if (dir && fs.existsSync(dir)) found = { path: dir, tests: testsIn(dir) }
  } catch {
    found = { path: '', tests: '' }
  }
  cache.set(`${root}/${project}`, found)
  return found
}
