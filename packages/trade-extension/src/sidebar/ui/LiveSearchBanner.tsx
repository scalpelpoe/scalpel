import { t } from '../../messages'
import { Banner } from './Banner'
import { SMALL_BTN } from './classes'

/** Says whether Scalpel announces this live search's new listings in game, with the switch for it. */
export function LiveSearchBanner({
  muted,
  disabled,
  onToggle,
}: {
  muted: boolean
  /** Settings can't be saved. */
  disabled?: boolean
  onToggle(): void
}): JSX.Element {
  return (
    <Banner>
      <span className="flex items-center gap-2">
        <span className="flex-1 min-w-0">{t(muted ? 'live_banner_muted' : 'live_banner_on')}</span>
        <button type="button" className={`${SMALL_BTN} shrink-0`} disabled={disabled} onClick={onToggle}>
          {t(muted ? 'live_unmute' : 'live_mute')}
        </button>
      </span>
    </Banner>
  )
}
