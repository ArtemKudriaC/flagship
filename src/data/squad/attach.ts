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
