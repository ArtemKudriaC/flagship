import { removal, type Op } from '../shared/contract'

type Obj = Record<string, unknown>

export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, (b as unknown[])[i]))
  }
  if (Array.isArray(b)) return false
  const ka = Object.keys(a as Obj)
  const kb = Object.keys(b as Obj)
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Obj)[k], (b as Obj)[k]))
}

export function getIn(root: unknown, path: string[]): unknown {
  let cur = root
  for (const k of path) {
    if (!isObj(cur)) return undefined
    cur = cur[k]
  }
  return cur
}

export function setIn(root: Obj, path: string[], value: unknown): void {
  let cur = root
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i]
    if (!isObj(cur[k])) cur[k] = {}
    cur = cur[k] as Obj
  }
  const last = path[path.length - 1]
  if (value === undefined) delete cur[last]
  else cur[last] = value
}

export function writeOps(root: Obj, path: string[], value: unknown, ops: Op[]): void {
  if (deepEqual(getIn(root, path), value)) return
  setIn(root, path, value)
  ops.push(value === undefined ? removal(path) : { p: path, v: value })
}

export function diff(a: unknown, b: unknown, path: string[] = [], ops: Op[] = []): Op[] {
  if (deepEqual(a, b)) return ops
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (!(k in b)) ops.push(removal([...path, k]))
    for (const k of Object.keys(b)) {
      if (!(k in a)) ops.push({ p: [...path, k], v: b[k] })
      else diff(a[k], b[k], [...path, k], ops)
    }
    return ops
  }
  ops.push(b === undefined ? removal(path) : { p: path, v: b })
  return ops
}

export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isObj(patch)) return patch
  if (Object.keys(patch).length === 1 && '$set' in patch) return patch.$set
  const out: Obj = isObj(target) ? { ...target } : {}
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k]
    else out[k] = mergePatch(out[k], v)
  }
  return out
}
