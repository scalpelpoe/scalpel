import { RARITY_COLORS } from '../constants'
import { getItemSize } from '../item-display'
import { m } from '@shared/paraglide/messages.js'

export { MOD_COLORS } from './mod-colors'
export { RARITY_COLORS, getItemSize }

export function formatTimeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(ms / 60000)
  if (mins < 1) return m.trade_time_just_now()
  if (mins < 60) return m.trade_time_min_ago({ count: mins })
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return m.trade_time_hour_ago({ count: hrs })
  const days = Math.floor(hrs / 24)
  return m.trade_time_day_ago({ count: days })
}
