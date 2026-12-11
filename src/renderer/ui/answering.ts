import type { Lead, Message } from '../../shared/contract'

export const GIVE_UP_MS = 10 * 60 * 1000
export const FORGET_MS = 60 * 60 * 1000

export type AnsweringView =
  | { kind: 'working'; now: string }
  | { kind: 'asleep' }
  | { kind: 'stopped' }
  | { kind: 'no-answer' }

type Voice = Pick<Lead, 'state' | 'now' | 'nowAt'>
type Line = Pick<Message, 'author' | 'ts' | 'n'>

export function lastOwnerLine(messages: readonly Line[]): Line | undefined {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].author === 'owner') return messages[i]
  return undefined
}

export function answeringView(lead: Voice | undefined, messages: readonly Line[], author: string, clock: number): AnsweringView | null {
  if (!lead) return null
  const ask = lastOwnerLine(messages)
  if (!ask) return null
  if (messages.some((m) => m.author === author && (m.n > ask.n || (m.n === ask.n && m.ts > ask.ts)))) return null
  const asked = Date.parse(ask.ts)
  if (Number.isFinite(asked) && clock - asked >= FORGET_MS) return null
  if (lead.state === 'asleep') return { kind: 'asleep' }
  if (lead.state === 'stopped') return { kind: 'stopped' }
  if (Number.isFinite(asked) && clock - asked >= GIVE_UP_MS) return { kind: 'no-answer' }
  const said = lead.nowAt ? Date.parse(lead.nowAt) : NaN
  return { kind: 'working', now: lead.now && Number.isFinite(said) && Number.isFinite(asked) && said >= asked ? lead.now : '' }
}

export const leftToGiveUp = (messages: readonly Line[], clock: number): number | undefined => {
  const asked = Date.parse(lastOwnerLine(messages)?.ts ?? '')
  return Number.isFinite(asked) ? Math.max(0, asked + GIVE_UP_MS - clock) : undefined
}

export const answeringLine = (view: AnsweringView, name: string): string | undefined => {
  if (view.kind === 'asleep') return `${name} is asleep, it answers when it wakes`
  if (view.kind === 'stopped') return `${name} is stopped`
  return undefined
}
