import type { Command, CommandError, CommandName, Op, Snapshot } from '../shared/contract'
import type { Exec } from './squad/runner'

export interface Entry { path: string[]; value: unknown }

export interface FileRule {
  pattern: RegExp
  json?: (m: RegExpMatchArray, data: any) => Entry[]
  line?: (m: RegExpMatchArray, rec: any, n: number) => Entry[]
}

export interface FakeCtx {
  snap: Snapshot
  now(): string
  uid(prefix: string): string
  read(rel: string): any
  write(rel: string, data: unknown): void
  append(rel: string, rec: unknown): void
  remove(rel: string): void
  list(dir: string): string[]
}

export interface SquadCtx {
  snap: Snapshot
  squad(args: string[]): Promise<string>
  exec: Exec
}

export interface LiveApi {
  snapshot(): Snapshot
  set(path: string[], value: unknown): void
}

export type FakeHandler = (args: any, ctx: FakeCtx) => void
export type SquadHandler = (args: any, ctx: SquadCtx) => Promise<void>

export interface RealReadCtx {
  root: string
  snap: Snapshot
  remote?: boolean
}

export type RealReader = (ctx: RealReadCtx) => Promise<Entry[]>

export interface DataArea {
  name: string
  reads?: RealReader[]
  rules: FileRule[]
  fake: Partial<Record<CommandName, FakeHandler>>
  squad: Partial<Record<CommandName, SquadHandler>>
  live?: (api: LiveApi) => () => void
}

export interface Source {
  start(emit: (ops: Op[]) => void): Promise<Snapshot>
  snapshot(): Snapshot
  run(cmd: Command): Promise<void>
  stop(): void
}

export class SourceError extends Error {
  constructor(public error: CommandError) {
    super(error.message)
  }
}

export const fail = (code: CommandError['code'], message: string, command?: string): never => {
  throw new SourceError({ code, message, command })
}

export const spread = (base: string[], data: Record<string, unknown>): Entry[] =>
  Object.entries(data).map(([k, value]) => ({ path: [...base, k], value }))
