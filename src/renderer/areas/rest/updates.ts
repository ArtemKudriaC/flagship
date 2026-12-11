import { create } from 'zustand'
import type { UpdateState } from '../../../shared/updates'

interface Api {
  state(): Promise<UpdateState>
  check(): Promise<UpdateState>
  install(): Promise<UpdateState>
  onChange(cb: (s: UpdateState) => void): () => void
}

const api = (): Api | undefined => (window as unknown as { flagship?: { updates?: Api } }).flagship?.updates

export const useUpdates = create<UpdateState>(() => ({ status: 'idle', version: '' }))

let wired = false

export function wireUpdates(): void {
  const a = api()
  if (wired || !a) return
  wired = true
  a.onChange((s) => useUpdates.setState(s, true))
  void a.state().then((s) => s && useUpdates.setState(s, true))
}

export const checkForUpdates = (): void => void api()?.check().then((s) => s && useUpdates.setState(s, true))
export const installUpdate = (): void => void api()?.install()

export function updateValue(u: UpdateState): string {
  if (u.status === 'error') return u.error ?? 'Update check failed'
  if (u.status === 'available' || u.status === 'downloading') return `Flagship ${u.next ?? 'update'} is downloading`
  if (u.status === 'ready') return `Flagship ${u.next ?? 'update'} is ready`
  if (u.status === 'none') return `Flagship ${u.version}, up to date`
  return `Flagship ${u.version}`
}
