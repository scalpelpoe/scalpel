import { m } from '@shared/paraglide/messages.js'

interface Props {
  target: 1 | 2
  onRestart: () => void
  onCancel: () => void
}

export function GameSwitchModal({ target, onRestart, onCancel }: Props): JSX.Element {
  const targetName = target === 2 ? 'Path of Exile 2' : 'Path of Exile'
  return (
    <div className="fixed inset-0 flex items-center justify-center z-[1000]" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <div
        className="bg-bg-card border border-border rounded p-6 flex flex-col gap-4"
        style={{ maxWidth: 420, width: '90%' }}
      >
        <h3 className="text-accent text-sm font-bold m-0">{m.game_switch_title({ game: targetName })}</h3>
        <p className="text-xs text-text m-0 leading-normal">{m.game_switch_body()}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} style={{ padding: '8px 20px' }}>
            {m.filter_picker_cancel()}
          </button>
          <button className="primary" onClick={onRestart} style={{ padding: '8px 20px' }}>
            {m.common_restart()}
          </button>
        </div>
      </div>
    </div>
  )
}
