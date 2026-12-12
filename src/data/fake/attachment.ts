import fs from 'node:fs'
import path from 'node:path'
import { fail } from '../source'

export function fakeAttachment(dir: string, id: string): { mime: string; data: string } {
  const file = path.join(dir, `${id}.png`)
  if (!fs.existsSync(file)) return fail('not-found', `attachment ${id} not found`)
  return { mime: 'image/png', data: fs.readFileSync(file).toString('base64') }
}
