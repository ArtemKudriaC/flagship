import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, type ReactNode } from 'react'

interface Props<T> {
  items: T[]
  rowHeight: number
  render: (item: T, index: number) => ReactNode
  getKey?: (item: T, index: number) => string
  overscan?: number
  testid?: string
  className?: string
}

export function VirtualList<T>({ items, rowHeight, render, getKey, overscan = 8, testid, className }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null)
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => ref.current,
    estimateSize: () => rowHeight,
    overscan,
    getItemKey: getKey ? (i) => getKey(items[i], i) : undefined,
  })
  return (
    <div ref={ref} className={className} style={{ flex: 1, minHeight: 0, overflow: 'auto', contain: 'strict' }} data-testid={testid}>
      <div style={{ height: v.getTotalSize(), position: 'relative', width: '100%' }}>
        {v.getVirtualItems().map((r) => (
          <div
            key={r.key}
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: r.size, transform: `translateY(${r.start}px)` }}
          >
            {render(items[r.index], r.index)}
          </div>
        ))}
      </div>
    </div>
  )
}
