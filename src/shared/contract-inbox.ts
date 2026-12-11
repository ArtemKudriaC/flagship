import type { Ask, Attachment, Check, Message, Thread } from './contract'

export interface DiffLine { kind: 'ctx' | 'add' | 'del'; text: string }

export interface AskView {
  row?: string
  age?: string
  waiting?: number
  checks?: Check[]
  files?: { path: string; delta: string }[]
  diff?: { file: string; range: string; lines: DiffLine[] }
  pr?: { label: string; url: string }
  secret?: { project: string; name: string }
  reference?: string
}

export type AskX = Ask & { view?: AskView }

export type EyeLook = 'dots' | 'working' | 'waiting'

export type MessageX = Message & { mark?: EyeLook; attachments: AttachmentX[] }

export type AttachmentX = Attachment & { snippet?: string; rowCount?: number; path?: string }

export type ThreadX = Thread

export const secretReference = (project: string, name: string): string => `keychain:squad/${project}/${name}`

export const leadAuthor = (project: string): string => `lead:${project}`

export const authorProject = (author: string): string | undefined => (author.startsWith('lead:') ? author.slice(5) : undefined)
