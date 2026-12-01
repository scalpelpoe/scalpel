import { MAP_REWARD_LABELS, type MapMod, type MapRewardId, type MapRewards } from '@shared/data/regex/map-mods'
import type { QualifierValues } from './Qualifiers'

const rewardIds = Object.keys(MAP_REWARD_LABELS) as MapRewardId[]

export function rewardTargets(qualifiers: QualifierValues): MapRewards {
  return Object.fromEntries(rewardIds.filter((id) => (qualifiers[id] ?? 0) > 0).map((id) => [id, qualifiers[id]]))
}

export function formatRewards(rewards: MapRewards = {}): string {
  return rewardIds
    .filter((id) => rewards[id] != null)
    .map((id) => `+${rewards[id]}% ${MAP_REWARD_LABELS[id]}`)
    .join(' · ')
}

/** With minimums, each target gets equal weight: a mod earns the fraction of each
 * minimum it covers, capped at one. Without minimums, mods rank by the sum of their
 * base bonuses. Ranking only guides review; the regex always tests the map totals. */
export function rewardScore(mod: MapMod, targets: MapRewards): number {
  const active = rewardIds.filter((id) => (targets[id] ?? 0) > 0)
  return active.length
    ? active.reduce((sum, id) => sum + Math.min(1, (mod.rewards?.[id] ?? 0) / targets[id]!), 0)
    : rewardIds.reduce((sum, id) => sum + (mod.rewards?.[id] ?? 0), 0)
}

function rankByReward(mods: MapMod[], targets: MapRewards) {
  const ranked = mods.map((mod) => ({ mod, score: rewardScore(mod, targets) }))
  ranked.sort((a, b) => b.score - a.score || a.mod.text.localeCompare(b.mod.text))
  return ranked
}

/** The same mods, highest reward score first (ties by text): ordering within a group. */
export function orderByReward(mods: MapMod[], targets: MapRewards): MapMod[] {
  return rankByReward(mods, targets).map((r) => r.mod)
}

/** One ungrouped ranking: the mods that score, then the ones that add nothing. */
export function rankMapRewards(mods: MapMod[], targets: MapRewards) {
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
