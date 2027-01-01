import { own } from '../mod-pools/resolve'
import type { UniqueRolls } from './types'

export interface StatRoll {
  min: number
  max: number
  /** How fine the numbers on the item are. */
  decimals: number
}

export type UniqueRollsReply =
  /** Site stat id -> roll. Empty for a unique that doesn't roll, or that the file doesn't know. */
  { status: 'rolls'; rolls: Record<string, StatRoll> } | { status: 'unavailable' }

/** How far each stat of a unique rolls. The page picks the name. */
export function resolveUniqueRolls(data: UniqueRolls, name: string): UniqueRollsReply {
  const packed = Object.entries(own(data.uniques, name) ?? {})
  const rolls = packed.map(([at, [min, max, decimals = 0]]) => [data.stats[Number(at)], { min, max, decimals }])
  return { status: 'rolls', rolls: Object.fromEntries(rolls) }
}
