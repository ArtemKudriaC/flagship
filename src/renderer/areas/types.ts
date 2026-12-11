import type { ReactNode } from 'react'

export interface BoardControl {
  testid: string
  expect: string
  steps?: string[]
  fill?: { testid: string; text: string } | { testid: string; text: string }[]
}

export interface BoardSpec {
  board: string
  route: string
  scenario?: string
  controls: BoardControl[]
}

export interface RouteProps {
  params: Record<string, string>
  query: Record<string, string>
}

export interface RouteDef {
  path: string
  render: (p: RouteProps) => ReactNode
}

export interface AreaModule {
  name: string
  routes: RouteDef[]
  overlays: Record<string, (arg: string) => ReactNode>
  modals: Record<string, (arg: string) => ReactNode>
}
