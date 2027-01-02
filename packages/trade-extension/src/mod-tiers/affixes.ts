import { isUnique, type ItemRef, own } from '../mod-pools/resolve'
import type { ModTiers } from './types'

/** Prefix, suffix, or one of each. */
export type Affix = 'p' | 's' | 'ps'

/** Site ids without their section -> what their mods are. */
export type Affixes = Record<string, Affix>

/**
 * What the explicit mods are on the item of a search: of its type, else of every type of its category, else of every type.
 * The mods of a unique are neither. Null when the data doesn't know.
 */
export function resolveAffixes(data: ModTiers, { name, type, category, rarity }: ItemRef): Affixes | null {
  if (!data.affixes) return null
  if (name || isUnique(rarity)) return {}
  const { stats, byLeaf } = data.affixes

  let leaves = Object.keys(byLeaf)
  if (type) {
    const leaf = own(data.bases, type)?.[0]
    if (!leaf) return null
    leaves = [leaf]
  } else if (category) {
    const known = own(data.categories, category)
    if (!known) return null
    leaves = known.leaves
  }

  const found = new Map<number, Affix>()
  for (const affix of ['p', 's'] as const)
    for (const leaf of leaves)
      for (const at of own(byLeaf, leaf)?.[affix] ?? []) {
        const before = found.get(at)
        found.set(at, before && before !== affix ? 'ps' : affix)
      }
  return Object.fromEntries([...found].map(([at, affix]) => [stats[at], affix]))
}
