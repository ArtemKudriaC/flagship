import fs from 'node:fs'
import path from 'node:path'
import { fail } from '../source'

export type OpenMode = 'open' | 'reveal' | 'save'

export interface AttachRoots {
  root: string
  userData: string
}

const RISKY = /\.(app|command|sh|pkg|dmg|terminal|workflow|bundle|framework|action|scpt|jar|exe|bat|ps1|webloc|inetloc|fileloc)$/i

const real = (p: string): string | null => {
  try {
    return fs.realpathSync(p)
  } catch {
    return null
  }
}

const inside = (base: string, file: string): string[] | null => {
  const rel = path.relative(base, file)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  return rel.split(path.sep)
}

export function planOpen(file: string, save: boolean, roots: AttachRoots): { mode: OpenMode; file: string } {
  if (!path.isAbsolute(file)) return fail('invalid-command', 'the attachment path is not absolute')
  const target = real(file)
  if (!target) return fail('not-found', 'the attachment file is not there')
  const squadBase = real(path.join(roots.root, '.claude', 'squad'))
  const ownBase = roots.userData ? real(path.join(roots.userData, 'attachments')) : null
  const fromSquad = squadBase ? inside(squadBase, target) : null
  const fromOwn = ownBase ? inside(ownBase, target) : null
  const allowed = (fromSquad && fromSquad.length >= 4 && fromSquad[1] === 'threads') || fromOwn
  if (!allowed) return fail('invalid-command', 'the attachment is outside the squad attachment folders')
  if (save) return { mode: 'save', file: target }
  const stat = fs.statSync(target)
  const risky = (fromSquad ?? fromOwn ?? []).some((part) => RISKY.test(part))
  if (risky || !stat.isFile() || stat.mode & 0o111) return { mode: 'reveal', file: target }
  return { mode: 'open', file: target }
}

const PASTE_MAX = 20 * 1024 * 1024
const PREVIEW_MAX = 8 * 1024 * 1024
const PREVIEW_MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

export function savePasted(attachments: unknown, userData: string, stamp = Date.now()): { path?: string }[] {
  if (!Array.isArray(attachments)) return []
  return (attachments as { path?: unknown; data?: unknown; name?: unknown }[]).map((a, i) => {
    if (typeof a?.path === 'string' && a.path) return a as { path: string }
    if (typeof a?.data !== 'string' || !a.data) return fail('invalid-command', 'An attached file has no content. Attach it again.')
    if (!userData) return fail('failed', 'This app has no folder to keep a pasted file in')
    const bytes = Buffer.from(a.data, 'base64')
    if (!bytes.length || bytes.length > PASTE_MAX) return fail('invalid-command', 'A pasted file is at most 20 MB')
    const name = path.basename(String(a.name ?? 'pasted.png')).replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(-80) || 'pasted.png'
    const dir = path.join(userData, 'attachments')
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const file = path.join(dir, `${stamp}-${i}-${name}`)
    fs.writeFileSync(file, bytes, { mode: 0o600 })
    return { ...a, data: undefined, path: file }
  })
}

export function readPreview(file: string, roots: AttachRoots): { mime: string; data: string } {
  const mime = PREVIEW_MIME[path.extname(file).toLowerCase()]
  if (!mime) return fail('invalid-command', 'only an image has a preview')
  const plan = planOpen(file, true, roots)
  const stat = fs.statSync(plan.file)
  if (!stat.isFile() || stat.size > PREVIEW_MAX) return fail('invalid-command', 'the image is too large to preview')
  return { mime, data: fs.readFileSync(plan.file).toString('base64') }
}
