import { useMemo } from 'react'
import type { Card, Project } from '../../../shared/contract'
import { href } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Button, Icon, JiraMark } from '../../ui'
import { groupBy, usePlan } from './PlanView'

const COL = 186
const NODE_W = 162
const ROW = 58
const TOP = 70
const SHOWN_WAITING = [3, 1]

interface Placed { col: number; row: number }
interface Chip { col: number; row: number; n: number }

interface Graph {
  placed: Map<string, Placed>
  chips: Chip[]
  kids: Map<string, string[]>
  rows: number
}

function descendants(kids: Map<string, string[]>, key: string): string[] {
  const seen = new Set<string>()
  const walk = (k: string) => {
    for (const c of kids.get(k) ?? []) {
      if (!seen.has(c)) {
        seen.add(c)
        walk(c)
      }
    }
  }
  walk(key)
  return [...seen]
}

function buildGraph(after: Card[]): Graph {
  const waiting = new Set(after.map((c) => c.key))
  const kids = new Map<string, string[]>()
  for (const c of after) for (const d of c.deps) kids.set(d, [...(kids.get(d) ?? []), c.key])
  const roots = [...kids.keys()]
    .filter((k) => !waiting.has(k))
    .map((k) => [k, descendants(kids, k).length] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
  const placed = new Map<string, Placed>()
  const chips: Chip[] = []
  const place = (key: string, col: number, row: number): number => {
    placed.set(key, { col, row })
    const ks = (kids.get(key) ?? []).filter((k) => !placed.has(k))
    if (!ks.length || col >= 3) return 1
    if (col === 2) {
      if (ks.length === 1) place(ks[0], 3, row)
      else chips.push({ col: 3, row, n: descendants(kids, key).length })
      return 1
    }
    let used = 0
    for (const k of ks) used += place(k, col + 1, row + used)
    return used
  }
  let row = 0
  for (const [root] of roots) {
    row += place(root, 0, row) + 1
  }
  return { placed, chips, kids, rows: roots.length ? row - 1 : 0 }
}

const x = (col: number) => 32 + col * COL
const y = (row: number) => TOP + row * ROW

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const listOf = (keys: string[]) => (keys.length < 2 ? keys.join('') : `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`)

const byKey = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

function Node({ card, label, ring, selected, href: to, left, top }: { card: Card | undefined; label: string; ring: string; selected: boolean; href: string; left: number; top: number }) {
  return (
    <a className="dnode" style={{ boxShadow: ring, left, top }} href={to} aria-current={selected ? 'true' : undefined} data-testid={`dep-node-${card?.key}`}>
      <span className="dnode__top">
        {card?.jira && <JiraMark />}
        <span className="dnode__key" title={card?.key}>{card?.key}</span>
        <span className="dnode__label">{label}</span>
      </span>
      <span className="dnode__title" title={card?.title}>{card?.short ?? card?.title}</span>
    </a>
  )
}

export function DepsView({ project, selected }: { project: Project; selected?: string }) {
  const plan = usePlan(project.id)
  const cards = useStore((s) => s.snap.cards)
  const graph = useMemo(() => buildGraph(plan.after), [plan.after])
  const { placed, chips, kids, rows } = graph

  const sel =
    (selected && placed.has(selected) && plan.after.some((c) => c.key === selected) ? selected : undefined) ??
    [...placed].filter(([k]) => plan.after.some((c) => c.key === k)).sort((a, b) => a[1].row - b[1].row || a[1].col - b[1].col)[0]?.[0]

  const chain = useMemo(() => {
    const set = new Set<string>()
    if (!sel) return set
    set.add(sel)
    for (const d of descendants(kids, sel)) set.add(d)
    const up = (k: string) => {
      for (const d of cards[k]?.deps ?? []) {
        if (!set.has(d)) {
          set.add(d)
          up(d)
        }
      }
    }
    up(sel)
    return set
  }, [sel, kids, cards])

  const edges = useMemo(() => {
    const out: { from: string; to: string }[] = []
    for (const key of placed.keys()) for (const d of cards[key]?.deps ?? []) if (placed.has(d) && placed.has(key)) out.push({ from: d, to: key })
    return out
  }, [placed, cards])

  const graphBottom = rows ? y(rows - 1) + 48 : TOP + 24
  const fileGroups = groupBy(plan.files, (c) => c.sharedFiles[0]).slice(0, 2)
  const filesTop = graphBottom + 46
  const rowsTop = filesTop + 32
  const detailTop = fileGroups.length ? rowsTop + (fileGroups.length - 1) * 44 + 32 + 32 : graphBottom + 32
  const selCard = sel ? cards[sel] : undefined
  const link = (key: string) => href(`/projects/${project.id}`, { tab: 'deps', sel: key, o: `card:${key}` })
  const ringOf = (key: string) => {
    const c = cards[key]
    if (key === sel) return '0 0 0 2px var(--ink), 0 0 0 5px var(--fill-avatar)'
    if (c?.state === 'running') return 'var(--shadow-ring-ink)'
    if (chain.has(key)) return '0 0 0 1.5px var(--ink)'
    return 'var(--shadow-ring)'
  }
  const labelOf = (key: string) => {
    if (key === sel) return 'selected'
    const c = cards[key]
    if (c?.state === 'running') return 'running'
    return c && c.state === 'queued' && c.blocker === 'ready' ? 'ready' : ''
  }

  const heldBy = sel ? descendants(kids, sel).sort(byKey) : []
  const parents = selCard?.deps ?? []
  const parentCard = parents.length === 1 ? cards[parents[0]] : undefined
  const parentNote = !parentCard
    ? ''
    : parentCard.state === 'running'
      ? `, which runs now${parentCard.progress ? `, ${parentCard.progress.label}` : ''}`
      : parentCard.state === 'queued' && parentCard.blocker === 'ready'
        ? ', which is ready'
        : ', which waits too'

  const chainFirst = () => {
    if (!sel) return
    const members = new Set([...chain].filter((k) => plan.order.includes(k)))
    const order = [...plan.order.filter((k) => members.has(k)), ...plan.order.filter((k) => !members.has(k))]
    void dispatch('card.reorder', { project: project.id, order }, () => [set(['queue', project.id], order)])
  }
  const removeDep = () => {
    if (!sel) return
    void dispatch('card.setDeps', { key: sel, deps: [] }, () => [set(['cards', sel, 'deps'], []), set(['cards', sel, 'blocker'], 'ready')])
  }
  const askLead = () => {
    if (!sel) return
    void dispatch('lead.tell', { project: project.id, text: `Why does ${sel} wait for ${listOf(parents)}?` })
  }

  const arrow = (id: string, fill: string) => (
    <marker id={id} orient="auto" markerWidth="6" markerHeight="6" refX="3" refY="3">
      <path d="M0 0 L6 3 L0 6 Z" fill={fill} />
    </marker>
  )

  return (
    <div className="deps" data-testid="deps">
      <div className="deps__canvas" style={{ height: detailTop }}>
        <div className="deps__head">
          <b>Waits for another card</b>
          <span style={{ color: 'var(--text-2)' }}>{plan.after.length}</span>
          <span className="deps__key" style={{ marginLeft: 'auto' }}>
            <svg width="22" height="8" aria-hidden="true"><path d="M1 4 H21" stroke="var(--line-strong)" strokeWidth="1.5" /></svg>
            starts after
          </span>
          <span className="deps__key">
            <svg width="22" height="8" aria-hidden="true"><path d="M1 4 H21" stroke="var(--ink)" strokeWidth="2" /></svg>
            chain of the selected card
          </span>
        </div>

        {rows === 0 && <div className="deps__empty" data-testid="deps-empty">Nothing waits for another card</div>}

        <svg aria-hidden="true" width="796" height={graphBottom} viewBox={`0 0 796 ${graphBottom}`} className="deps__edges">
          <defs>
            {arrow('arrow-ink', 'var(--ink)')}
            {arrow('arrow-grey', 'var(--line-strong)')}
          </defs>
          {edges.map(({ from, to }) => {
            const a = placed.get(from)!
            const b = placed.get(to)!
            const dark = chain.has(from) && chain.has(to)
            const px = x(a.col) + NODE_W
            const py = y(a.row) + 24
            const cx = x(b.col)
            const cy = y(b.row) + 24
            return (
              <path
                key={`${from}-${to}`}
                d={`M ${px} ${py} H ${px + 12} V ${cy} H ${cx - 4}`}
                stroke={dark ? 'var(--ink)' : 'var(--line-strong)'}
                strokeWidth={dark ? 2 : 1.5}
                markerEnd={`url(#${dark ? 'arrow-ink' : 'arrow-grey'})`}
              />
            )
          })}
        </svg>

        {[...placed].map(([key, p]) => (
          <Node key={key} card={cards[key]} left={x(p.col)} top={y(p.row)} label={labelOf(key)} ring={ringOf(key)} selected={key === sel} href={link(key)} />
        ))}
        {chips.map((c) => (
          <span key={`${c.col}-${c.row}`} className="dchip" style={{ left: x(c.col), top: y(c.row) + 12 }} data-testid={`dep-more-${c.row}`}>+{c.n} more</span>
        ))}

        {fileGroups.length > 0 && (
          <>
            <div className="deps__files" style={{ top: filesTop }}>
              <b>Same files, one at a time</b>
              <span style={{ color: 'var(--text-2)' }}>{plan.files.length}</span>
            </div>
            {fileGroups.map(([file], i) => {
              const top = rowsTop + i * 44
              const runner = plan.running.find((c) => c.sharedFiles.includes(file))
              const waiting = plan.files.filter((c) => c.sharedFiles[0] === file)
              const cap = SHOWN_WAITING[i] ?? 1
              const boxes = [...(runner ? [runner] : []), ...waiting.slice(0, cap)]
              const more = waiting.length - cap
              return (
                <div key={file} data-testid={`files-${file}`}>
                  <span className="dfile" style={{ top }}>
                    <Icon name="file" size={11} />
                    <span className="dfile__text" title={file}>{file}</span>
                  </span>
                  {boxes.map((c, j) => (
                    <span key={c.key}>
                      {j > 0 && (
                        <svg aria-hidden="true" width="18" height="2" style={{ position: 'absolute', left: 160 + j * 114 - 18, top: top + 15 }}>
                          <path d="M0 1 H18" stroke="var(--faint)" strokeWidth="1.5" strokeDasharray="3 3" />
                        </svg>
                      )}
                      <span className="dbox" style={{ left: 160 + j * 114, top, boxShadow: c.state === 'running' ? 'var(--shadow-ring-ink)' : 'var(--shadow-ring)' }} title={c.key}>
                        <span className="dbox__text">{c.key}</span>
                      </span>
                    </span>
                  ))}
                  {more > 0 && <span className="dchip" style={{ left: 160 + boxes.length * 114, top: top + 4 }}>+{more} more</span>}
                </div>
              )
            })}
          </>
        )}
      </div>

      {selCard && (
        <div className="deps__detail" data-testid="deps-detail">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ color: 'var(--text-3)', fontSize: 'var(--fs-meta)', flex: 'none', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={selCard.key}>
              {selCard.jira && <JiraMark />}
              {selCard.key}
            </span>
            <b style={{ fontSize: 'var(--fs-section)' }}>{selCard.title}</b>
          </div>
          <div style={{ marginTop: 6, lineHeight: 1.6 }}>
            Starts after <b>{listOf(parents)}</b>
            {parentNote}.
            <br />
            {heldBy.length
              ? `Holds ${plural(heldBy.length, 'card')}: ${heldBy.length > 3 ? `${heldBy.slice(0, 3).join(', ')} and ${heldBy.length - 3} more` : listOf(heldBy)}. The chain is ${plural(heldBy.length + 1, 'card')} long.`
              : 'Nothing waits for it.'}
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            <Button size="s" variant="primary" onClick={chainFirst} data-testid="deps-chain-first">Put this chain first</Button>
            <Button size="s" onClick={removeDep} data-testid="deps-remove">Remove the dependency</Button>
            <Button size="s" onClick={askLead} data-testid="deps-ask-lead">Ask the lead</Button>
          </div>
        </div>
      )}
    </div>
  )
}
