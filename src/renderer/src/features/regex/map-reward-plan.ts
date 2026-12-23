import { MAP_REWARD_LABELS, type MapRewardId, type MapRewards } from '@shared/data/regex/map-mods'
import type { QualifierValues } from './Qualifiers'

const rewardIds = Object.keys(MAP_REWARD_LABELS) as MapRewardId[]

export function rewardTargets(qualifiers: QualifierValues): MapRewards {
  return Object.fromEntries(rewardIds.filter((id) => (qualifiers[id] ?? 0) > 0).map((id) => [id, qualifiers[id]]))
}

export interface RewardMod {
  text: string
  rewards?: Record<string, number>
}

export function formatRewards(
  rewards: Record<string, number> = {},
  labels: Record<string, string> = MAP_REWARD_LABELS,
): string {
  return Object.entries(labels)
    .filter(([id]) => rewards[id] != null)
    .map(([id, label]) => `+${rewards[id]}% ${label}`)
    .join(' · ')
}

/** With minimums, each target gets equal weight: a mod earns the fraction of each
 * minimum it covers, capped at one. Without minimums, mods rank by the sum of their
 * base bonuses. Ranking only guides review; the regex always tests the map totals. */
export function rewardScore(mod: RewardMod, targets: Record<string, number>): number {
  const active = Object.entries(targets).filter(([, min]) => min > 0)
  return active.length
    ? active.reduce((sum, [id, min]) => sum + Math.min(1, (mod.rewards?.[id] ?? 0) / min), 0)
    : Object.values(mod.rewards ?? {}).reduce((sum, value) => sum + value, 0)
}

function rankByReward<T extends RewardMod>(mods: T[], targets: Record<string, number>) {
  const ranked = mods.map((mod) => ({ mod, score: rewardScore(mod, targets) }))
  ranked.sort((a, b) => b.score - a.score || a.mod.text.localeCompare(b.mod.text))
  return ranked
}

/** The same mods, highest reward score first (ties by text): ordering within a group. */
export function orderByReward<T extends RewardMod>(mods: T[], targets: Record<string, number>): T[] {
  return rankByReward(mods, targets).map((r) => r.mod)
}

/** One ungrouped ranking: the mods that score, then the ones that add nothing. */
export function rankMapRewards<T extends RewardMod>(mods: T[], targets: Record<string, number>) {
  const ranked = rankByReward(mods, targets)
  return [
    {
      key: 'contributors',
      label: 'Sorted by Rewards',
      mods: ranked.filter((r) => r.score > 0).map((r) => r.mod),
    },
    { key: 'other', label: 'Other modifiers', mods: ranked.filter((r) => r.score === 0).map((r) => r.mod) },
  ].filter((group) => group.mods.length)
}
