import { Header, Screen } from './Screen'

export function Placeholder({ title, boards }: { title: string; boards: string }) {
  return (
    <Screen header={<Header title={title} />}>
      <div className="placeholder" data-testid="placeholder">
        <div>
          <b>{title}</b>
          Not built yet. Boards: {boards}
        </div>
      </div>
    </Screen>
  )
}
