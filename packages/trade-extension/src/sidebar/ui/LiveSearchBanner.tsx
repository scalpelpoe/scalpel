import { useEffect, useState } from 'react'
import { type MessageKey, t } from '../../messages'
import { useEnv } from '../env'
import { Banner } from './Banner'
import { SMALL_BTN } from './classes'

const RECHECK_MS = 3_000

/** Whether Scalpel is connected, kept current; null until the first answer. */
function useLinked(): boolean | null {
  const env = useEnv()
  const [linked, setLinked] = useState<boolean | null>(null)
  useEffect(() => {
    let mounted = true
    const check = () =>
      void env.isLinked().then(
        (v) => mounted && setLinked(v),
        () => mounted && setLinked(false),
      )
    check()
    const timer = setInterval(check, RECHECK_MS)
    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [env])
  return linked
}

function linkText(linked: boolean | null): MessageKey {
  if (linked === null) return 'live_banner_checking'
  if (linked) return 'live_banner_on'
  return import.meta.env.FIREFOX ? 'live_banner_off_firefox' : 'live_banner_off'
}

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
  const linked = useLinked()
  return (
    <Banner>
      <span className="flex flex-wrap items-center gap-2">
        <span className="flex-1">{t(muted ? 'live_banner_muted' : linkText(linked))}</span>
        {(muted || linked !== false) && (
          <button type="button" className={`${SMALL_BTN} shrink-0 ml-auto`} disabled={disabled} onClick={onToggle}>
            {t(muted ? 'live_unmute' : 'live_mute')}
          </button>
        )}
      </span>
    </Banner>
  )
}
