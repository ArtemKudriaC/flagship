export interface CardDetail {
  spent?: string
  needsYou?: boolean
  eta?: string
  held?: { kind: 'question'; id: string } | { kind: 'rule'; project: string; risk: string }
  failure?: { headline: string; text: string; runs: number; retryHours: number }
  merge?: { url: string; forge: string; at: string; how: string; runs: number; minutes: number; jiraMoved: boolean }
}
