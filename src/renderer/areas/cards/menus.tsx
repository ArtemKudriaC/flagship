import type { MouseEvent, ReactNode } from 'react'
import { setQuery, useRoute } from '../../router'
import { FilterButton, Menu, type MenuItem } from '../../ui'

export function useMenu(name: string) {
  const open = useRoute().query.menu === name
  return {
    open,
    toggle: () => setQuery({ menu: open ? null : name }),
    close: () => setQuery({ menu: null }),
    guard: { onMouseDown: (e: MouseEvent) => e.stopPropagation() },
  }
}

export function Anchor({ guard, children }: { guard: { onMouseDown: (e: MouseEvent) => void }; children: ReactNode }) {
  return <span className="cards-anchor" {...guard}>{children}</span>
}

export function FilterMenu({ name, label, value, items, testid }: { name: string; label: string; value: string; items: MenuItem[]; testid: string }) {
  const m = useMenu(name)
  return (
    <Anchor guard={m.guard}>
      <FilterButton label={label} value={value} onClick={m.toggle} data-testid={testid} />
      {m.open && <Menu items={items} onClose={m.close} style={{ top: 34, left: 0 }} testid={`${testid}-menu`} />}
    </Anchor>
  )
}
