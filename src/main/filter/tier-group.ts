import type { FilterFile, MatchResult, PoeItem, TierGroup, TierSibling } from '@shared/types'
import { destinationBlocked, sourceLockFor } from '@shared/filter-move'
import { isStackTier } from '@shared/stack-tiers'
import { evaluateBlock } from './matcher'
import { listStackLooks, stackLookOf } from './stack-tiers'

/**
 * FilterBlade tags its catch-alls by what they do, not by what they catch: every
 * leftover hide block in the file is `hidelayer`, whether it is about rares,
 * flasks or everything. Sharing one of these typePaths does not make two blocks
 * tiers of the same list.
 */
const CATCH_ALL_TYPE_PATHS = new Set(['hidelayer', 'anyremaining'])

/**
 * The typePath whose tiers this item should be offered.
 *
 * Normally the one it landed on. A unique that no `uniques` tier names, in a
 * filter without the `uniques->restex` fallback, drops to a catch-all instead.
 * Its real tiers are still the `uniques` ones, and without them the only way to
 * show the item is to show the whole catch-all (#595).
 */
function destinationTypePath(activeTypePath: string, item: PoeItem): string {
  return item.rarity === 'Unique' && CATCH_ALL_TYPE_PATHS.has(activeTypePath) ? 'uniques' : activeTypePath
}

/** The looks a player-added stack size can switch to, in the shape of a tier list.
 *  The block itself stands in for the look it follows, or is a tier of its own once
 *  the player has restyled it. */
function buildLookGroup(filter: FilterFile, activeMatch: MatchResult, item: PoeItem, typePath: string): TierGroup {
  const own = activeMatch.block
  const looks = listStackLooks(filter)
  const followed = stackLookOf(own, looks)
  const sibling = (tier: string, block: TierSibling['block'], blockIndex: number): TierSibling => {
    const { evaluatedConditions, hasUnknowns } = evaluateBlock(block, item)
    const isFirstMatch = blockIndex === activeMatch.blockIndex
    return {
      tier,
      visibility: block.visibility,
      blockIndex,
      block,
      match: { block, blockIndex, isFirstMatch, evaluatedConditions, hasUnknowns },
    }
  }
  const siblings = looks.map((look) =>
    look === followed
      ? sibling(look.tier, own, activeMatch.blockIndex)
      : sibling(look.tier, { ...look.block, visibility: 'Show', conditions: own.conditions }, look.blockIndex),
  )
  if (!followed) siblings.unshift(sibling('custom', own, activeMatch.blockIndex))
  return { looks: true, typePath, siblings, currentTier: followed?.tier ?? 'custom' }
}

/**
 * Build the tier dropdown for the block an item landed on: the tiers of its
 * list (see `destinationTypePath`) that could actually receive it.
 *
 * "Could receive it" does a lot of work. A tier is only a destination if naming
 * the base there would change which block catches the item -- so a tier gated on
 * conditions the item fails is left out entirely. That is the common shape in
 * PoE2: FilterBlade's trial coins are four `ItemLevel` bands over one base, and
 * an ilvl 83 coin belongs to exactly one of them by definition. Offering the
 * other three as somewhere to "move" it is meaningless, because the tier is a
 * range, not a list you can be added to.
 *
 * Kept out of evaluation.ts so it can be tested without dragging in the overlay
 * window, the clipboard and the price pipeline.
 */
export function buildTierGroup(filter: FilterFile, activeMatch: MatchResult, item: PoeItem): TierGroup | undefined {
  const tag = activeMatch.block.tierTag
  if (!tag) return undefined
  if (isStackTier(activeMatch.block)) return buildLookGroup(filter, activeMatch, item, tag.typePath)

  // Can the current tier hand the base over? When it cannot, the item stays
  // matched there after the move, so only a destination that already sits
  // earlier in the file can take effect.
  const sourceLock = sourceLockFor(activeMatch.block, item.baseType)

  const typePath = destinationTypePath(tag.typePath, item)

  const siblings: TierSibling[] = []
  for (let i = 0; i < filter.blocks.length; i++) {
    const b = filter.blocks[i]
    if (b.tierTag && (b.tierTag.typePath === typePath || i === activeMatch.blockIndex)) {
      const evaluation = evaluateBlock(b, item)
      const blocked =
        i === activeMatch.blockIndex
          ? undefined
          : (destinationBlocked(b, (conds) => evaluateBlock({ conditions: conds }, item).matches) ??
            (sourceLock && i > activeMatch.blockIndex ? 'outranked' : undefined))
      // A tier that cannot catch this item is not a destination, so it is not
      // offered. Listing it -- greyed out or not -- only invites the click that
      // used to write a change and snap straight back.
      if (blocked) continue
      siblings.push({
        tier: b.tierTag.tier,
        visibility: b.visibility,
        blockIndex: i,
        block: b,
        match: {
          block: b,
          blockIndex: i,
          isFirstMatch: i === activeMatch.blockIndex,
          evaluatedConditions: evaluation.evaluatedConditions,
          hasUnknowns: evaluation.hasUnknowns,
        },
      })
    }
  }

  // A lone tier still gets a group: the dropdown's Remove row is itself a choice,
  // so a one-entry list is not an empty one. Only a block with no tier tag at all
  // (handled above) has nothing to show.
  if (siblings.length === 0) return undefined

  // If siblings with this base type are differentiated only by threshold conditions
  // (StackSize, Quality, MemoryStrands), the slider handles navigation - hide the dropdown.
  // But if different tiers have different base type lists, that's normal tiering.
  const baseType = item.baseType
  const siblingsWithBaseType = siblings.filter((s) =>
    s.block.conditions.some((c) => c.type === 'BaseType' && c.values.includes(baseType)),
  )
  if (siblingsWithBaseType.length > 1) {
    // Check if these siblings have the same base type list (threshold-only differentiation)
    const thresholdTypes = new Set(['StackSize', 'Quality', 'MemoryStrands'])
    const allSameBaseTypes = siblingsWithBaseType.every((s) => {
      const btValues = s.block.conditions
        .filter((c) => c.type === 'BaseType')
        .flatMap((c) => c.values)
        .sort()
        .join(',')
      const firstBtValues = siblingsWithBaseType[0].block.conditions
        .filter((c) => c.type === 'BaseType')
        .flatMap((c) => c.values)
        .sort()
        .join(',')
      return btValues === firstBtValues
    })
    const differByThresholdOnly =
      allSameBaseTypes && siblingsWithBaseType.some((s) => s.block.conditions.some((c) => thresholdTypes.has(c.type)))
    if (differByThresholdOnly) return undefined
  }

  return { typePath, siblings, currentTier: tag.tier }
}
