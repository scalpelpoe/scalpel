import { useRef, useState } from 'react'
import type { TradeActionResult } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'
import type { TradeActionStatus } from '../../shared/trade-results/TradeActionButton'

/** Travel to Hideout or Whisper for a live hit. `act` resolves to the outcome, or null when one is already running. */
export function useLiveAction(key: string): {
  status: TradeActionStatus | undefined
  act: () => Promise<TradeActionResult | null>
} {
  const [status, setStatus] = useState<TradeActionStatus>()
  const pending = useRef(false)

  const act = async (): Promise<TradeActionResult | null> => {
    if (pending.current) return null
    pending.current = true
    setStatus({ status: 'pending' })
    let result: TradeActionResult
    try {
      result = await window.api.liveHitAct(key)
    } catch {
      result = { status: 'failed', message: m.trade_request_failed_fallback() }
    }
    pending.current = false
    setStatus(result)
    return result
  }

  return { status, act }
}
