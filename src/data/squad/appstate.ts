import fs from 'node:fs'
import path from 'node:path'

export interface AppFile {
  settings: Record<string, unknown>
  proposals: Record<string, 'approved' | 'rejected' | 'open'>
  discardedDrafts: string[]
  editedDrafts: string[]
  chiefStarts: { id: string; ts: string }[]
  marks: Record<string, number>
  dismissedAsks: string[]
  deletedThreads: string[]
  hiddenAt: Record<string, string>
  hiddenProjects: string[]
  servers: { id: string; host: string; user: string }[]
  server: string
}

const EMPTY = (): AppFile => ({ settings: {}, proposals: {}, discardedDrafts: [], editedDrafts: [], chiefStarts: [], marks: {}, dismissedAsks: [], deletedThreads: [], hiddenAt: {}, hiddenProjects: [], servers: [], server: '' })

export class AppState {
  private data: AppFile = EMPTY()
  private file: string

  constructor(dir: string) {
    this.file = dir ? path.join(dir, 'app-state.json') : ''
    this.load()
  }

  private load(): void {
    if (!this.file) return
    try {
      this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }
    } catch {
      this.data = EMPTY()
    }
  }

  get value(): AppFile {
    return this.data
  }

  update(change: (d: AppFile) => void): void {
    change(this.data)
    if (!this.file) return
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2))
    fs.renameSync(tmp, this.file)
  }
}
