import { useEffect, useRef } from 'react'
import type { Effort } from '../../../shared/contract'

export const EFFORT_LABELS: Record<Effort, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
export const EFFORT_IDS = Object.keys(EFFORT_LABELS) as Effort[]

export interface SelectOption { id: string; label: string }

interface SelectProps {
  value: string
  options: SelectOption[]
  open: boolean
  onOpen: () => void
  onClose: () => void
  onPick: (id: string) => void
  testid: string
  label: string
  small?: boolean
  listWidth?: number
}

export function Select({ value, options, open, onOpen, onClose, onPick, testid, label, small, listWidth }: SelectProps) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [open, onClose])
  const current = options.find((o) => o.id === value)
  return (
    <span ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={small ? 'fsel fsel--sm' : 'fsel'}
        onClick={open ? onClose : onOpen}
        data-testid={testid}
      >
        {current?.label ?? value}
        <span className="fsel__caret">▾</span>
      </button>
      {open && (
        <div role="listbox" className="flist" style={listWidth ? { width: listWidth } : undefined} data-testid={`${testid}-list`}>
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={o.id === value}
              className="fopt"
              onClick={() => {
                onPick(o.id)
                onClose()
              }}
              data-testid={`${testid}-${o.id}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </span>
  )
}

export function Stepper({ value, min = 1, max = 12, onChange, testid }: { value: number; min?: number; max?: number; onChange: (n: number) => void; testid: string }) {
  return (
    <span className="stepper">
      <button type="button" aria-label="Fewer workers" disabled={value <= min} onClick={() => onChange(value - 1)} data-testid={`${testid}-minus`}>{'−'}</button>
      <b>{value}</b>
      <button type="button" aria-label="More workers" disabled={value >= max} onClick={() => onChange(value + 1)} data-testid={`${testid}-plus`}>+</button>
    </span>
  )
}

export function Check() {
  return (
    <span className="tick">
      <svg width="8" height="8" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 12.5l5 5L20 6.5" stroke="var(--on-ink)" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
