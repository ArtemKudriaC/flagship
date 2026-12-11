export interface ChiefAction {
  label: string
  command?: string
  key?: string
  text?: string
  primary?: boolean
  args?: Record<string, unknown>
  route?: string
}

export interface ChiefDraft {
  id: string
  to: string[]
  text: string
}

export interface ChiefNext {
  label: string
  text: string
}
