import gregPortrait from '../../assets/other/greg.png'
import { Button } from '../../components/primitives/Button'
import { m } from '@shared/paraglide/messages.js'

/** Shown when the trade API won't run a search, or part of one, for a guest. */
export function TradeLoginCard({ onLogin }: { onLogin: () => void }): JSX.Element {
  return (
    <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-bg-card">
      <img src={gregPortrait} alt="" className="w-[38px] shrink-0 pointer-events-none select-none" />
      <div className="flex-1 min-w-0 text-[11px] text-text">{m.price_check_too_complicated()}</div>
      <div className="shrink-0 whitespace-nowrap">
        <Button variant="primary" size="sm" onClick={onLogin}>
          {m.price_check_login()}
        </Button>
      </div>
    </div>
  )
}
