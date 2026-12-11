export const cx = (...a: (string | false | null | undefined)[]): string => a.filter(Boolean).join(' ')

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s)

export function hhmm(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

export const isOpenCard = (c: { state: string }): boolean => c.state !== 'done' && c.state !== 'archived'
