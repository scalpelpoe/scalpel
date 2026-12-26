import { useEffect, useState } from 'react'
import { m } from '@shared/paraglide/messages.js'
import { formatMMSS } from './TradeTimeoutBanner'

/** The Search button's label during a trade timeout. Ticks on its own so the panel doesn't re-render. */
export function TimeoutSearchLabel({ until }: { until: number }): JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  return <span className="tabular-nums">{m.price_check_search_again_in({ time: formatMMSS(until - now) })}</span>
}
