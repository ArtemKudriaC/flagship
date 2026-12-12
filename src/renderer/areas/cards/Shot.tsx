import { setQuery } from '../../router'
import { useStore } from '../../store'
import { Modal } from '../../ui'

const BARS_BEFORE = [[18, 62, 30], [40, 48, 44], [62, 70, 22], [84, 40, 52], [106, 54, 38], [128, 66, 26], [150, 44, 48], [172, 58, 34]]
const BARS_AFTER = [[18, 40, 52, 'var(--faint)'], [40, 52, 40, 'var(--faint)'], [62, 64, 28, 'var(--ink)']]

export const hasShot = (id?: string): boolean => !!id && (/^https?:\/\//.test(id) || id === 'retry-chart-before' || id === 'retry-chart-after')

export function Shot({ id, label }: { id: string; label: string }) {
  if (/^https?:\/\//.test(id)) return <img src={id} alt={`${label} screenshot`} style={{ display: 'block', width: '100%', borderRadius: 6 }} />
  const known = id === 'retry-chart-before' || id === 'retry-chart-after'
  const before = id === 'retry-chart-before'
  return (
    <svg viewBox="0 0 200 112" width="100%" role="img" aria-label={`${label} screenshot`}>
      <rect x="0" y="0" width="200" height="112" rx="6" fill="var(--surface)" />
      <rect x="10" y="9" width="70" height="6" rx="3" fill="var(--line-mid)" />
      {known && before && BARS_BEFORE.map(([x, y, h]) => <rect key={x as number} x={x as number} y={y as number} width="14" height={h as number} rx="2" fill="var(--faint)" />)}
      {known && !before && BARS_AFTER.map(([x, y, h, f]) => <rect key={x as number} x={x as number} y={y as number} width="14" height={h as number} rx="2" fill={f as string} />)}
      {!known && (
        <>
          <rect x="10" y="30" width="180" height="6" rx="3" fill="var(--fill-avatar)" />
          <rect x="10" y="44" width="150" height="6" rx="3" fill="var(--fill-avatar)" />
          <rect x="10" y="58" width="90" height="14" rx="3" fill="var(--ink)" />
        </>
      )}
      <path d="M12 96 H192" stroke="var(--fill-avatar)" />
      {known && <text x="12" y="107" fontSize="7" fill="var(--text-3)" fontFamily="Inter, sans-serif">{before ? 'tasks, last 7 days' : 'runs, ISO week 48 to 50'}</text>}
    </svg>
  )
}

export function ShotModal({ arg }: { arg: string }) {
  const [key, side] = arg.split(':')
  const label = side === 'after' ? 'After' : 'Before'
  const id = useStore((s) => s.snap.cards[key]?.review?.mr[side === 'after' ? 'after' : 'before'])
  return (
    <Modal title={`${label}, ${key}`} onClose={() => setQuery({ m: null })}>
      <div className="cards-zoom">
        <Shot id={id ?? ''} label={label} />
      </div>
    </Modal>
  )
}
