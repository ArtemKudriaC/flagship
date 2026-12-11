import { useState } from 'react'
import { setQuery } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Button, Icon } from '../../ui'

export function MoveModal({ cardKey }: { cardKey: string }) {
  const card = useStore((s) => s.snap.cards[cardKey])
  const machines = useStore((s) => s.snap.machines)
  const others = Object.values(machines).filter((m) => !m.current).sort((a, b) => Number(b.online) - Number(a.online))
  const [pick, setPick] = useState(others.find((m) => m.online)?.id)
  const close = () => setQuery({ m: null })
  const target = pick ? machines[pick] : undefined
  const send = () => {
    if (!target) return
    setQuery({ m: null, o: null })
    void dispatch('card.sendToMachine', { key: cardKey, machine: target.id }, () => [set(['cards', cardKey], undefined)])
  }
  return (
    <>
      <div className="scrim" style={{ zIndex: 21 }} onClick={close} data-testid="scrim" />
      <div className="cards-modalwrap" style={{ paddingTop: 120 }}>
        <form className="cards-form cards-form--move" aria-label="Send to another machine" data-testid="move-modal" onSubmit={(e) => { e.preventDefault(); send() }}>
          <h2>Send {card?.key ?? cardKey} to another machine</h2>
          <p>It leaves this Mac’s queue and the lead there takes it.</p>
          <div className="cards-machines" role="radiogroup" aria-label="Machines">
            {others.map((m) =>
              m.online ? (
                <button key={m.id} type="button" role="radio" aria-checked={pick === m.id} className="cards-machine" onClick={() => setPick(m.id)} data-testid={`move-machine-${m.id}`}>
                  <span className="cards-radio" />
                  <span className="cards-machine__icon"><Icon name={m.kind === 'server' ? 'server' : 'mac'} size={16} /></span>
                  <span className="cards-machine__text"><b style={{ fontWeight: 600 }}>{m.name}</b><br /><span>{m.detail}</span></span>
                </button>
              ) : (
                <div key={m.id} role="radio" aria-checked={false} aria-disabled="true" className="cards-machine" data-testid={`move-machine-${m.id}`}>
                  <span className="cards-radio" />
                  <span className="cards-machine__icon"><Icon name={m.kind === 'server' ? 'server' : 'mac'} size={16} /></span>
                  <span className="cards-machine__text"><b style={{ fontWeight: 600 }}>{m.name}</b><br /><span>{m.detail}</span></span>
                </div>
              ),
            )}
          </div>
          <div className="cards-box">Moves the card, its done conditions and its files. Nothing has run yet, so no code moves.</div>
          <div className="cards-foot">
            <Button onClick={close} data-testid="move-cancel">Cancel</Button>
            <Button variant="primary" type="submit" disabled={!target} data-testid="move-send">{target ? `Send to ${target.id}` : 'Send'}</Button>
          </div>
        </form>
      </div>
    </>
  )
}
