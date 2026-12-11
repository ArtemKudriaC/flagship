export type MergePolicy = 'never' | 'low' | 'medium'

export interface TaskSource {
  id: 'jira' | 'gitlab' | 'github'
  detail: string
  on: boolean
}

export interface FolderInfo {
  path: string
  name: string
  branch: string
  remote: { host: 'GitLab' | 'GitHub'; origin: string }
  tests: string
  known?: boolean
}

export const MODELS = ['Opus 5.5', 'Sonnet 5.5']

export const SOURCE_LABELS: Record<TaskSource['id'], string> = { jira: 'Jira', gitlab: 'GitLab issues', github: 'GitHub issues' }

export const folderName = (path: string): string => path.split('/').filter(Boolean).pop() ?? 'project'

export const projectSlug = (path: string, name?: string): string =>
  (name ?? folderName(path)).toLowerCase().replace(/[^a-z0-9-]+/g, '-')
