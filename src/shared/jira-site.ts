const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i

export function normaliseJiraSite(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let text = input.trim()
  if (SCHEME.test(text)) {
    if (!/^https:\/\//i.test(text)) return null
    text = text.replace(SCHEME, '')
  }
  const host = text.split(/[/?#]/)[0].toLowerCase()
  if (!host || host.length > 253) return null
  const labels = host.split('.')
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null
  if (/^(\d+|0x[0-9a-f]*)$/.test(labels[labels.length - 1])) return null
  return `https://${host}`
}

export const jiraSiteHost = (origin: string): string => origin.replace(/^https:\/\//, '')

export const jiraEmailProblem = (email: unknown): string | null => {
  if (typeof email !== 'string' || !email.trim()) return 'the Jira email is empty'
  if (email.length > 254 || !/^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(email.trim())) return 'the Jira email is not an email address'
  return null
}
