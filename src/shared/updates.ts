export type UpdateStatus = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error'

export interface UpdateState {
  status: UpdateStatus
  version: string
  next?: string
  error?: string
}
