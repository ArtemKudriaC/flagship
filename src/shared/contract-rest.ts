import type { Limits, Project, Proposal } from './contract'

export interface RestLimits extends Limits {
  startsTotal?: number
}

export interface RestProposal extends Proposal {
  since?: string
  repo?: string
  result?: string
}

export interface RestProject extends Project {
  archivedAt?: string
  cardsDone?: number
}

export interface RestSettings {
  pushToPhone?: boolean
}

export interface ImproveMetric {
  id: string
  label: string
  before: string
  after: string
  change?: 'better' | 'same' | 'worse'
}

export interface ImproveSummary {
  metrics: ImproveMetric[]
}
