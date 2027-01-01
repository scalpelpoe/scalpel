import stackSizes from '@shared/data/items/stack-sizes-poe2.json'
import type { PoeItem } from '@shared/types'

/** What a currency tab slot holds. Copying an item there gives this number in
 *  place of the item's own limit. */
const TAB_LIMITS = [5_000, 10_000, 50_000]

/**
 * The largest stack of a PoE2 currency. The copied text wins, because it is right
 * even after a patch changes a limit. Undefined when neither source knows.
 */
export function maxStackOf(item: Pick<PoeItem, 'baseType' | 'maxStackSize'>): number | undefined {
  const copied = item.maxStackSize
  if (copied && !TAB_LIMITS.includes(copied)) return copied
  return (stackSizes as Record<string, number>)[item.baseType]
}
