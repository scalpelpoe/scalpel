import type { FilterFile, MatchResult, PoeItem, StackHideRange, TierTag } from '@shared/types'
import { checkRemovable } from '@shared/filter-removal'
import { isStackTier } from '@shared/stack-tiers'
import { evaluateBlock, findMatchingBlocks, findStackSizeBreakpoints } from './matcher'

export interface RemovalTarget {
  blockIndex: number
  tierTag?: TierTag
}

export interface SkippedTarget extends RemovalTarget {
  /** Why this tier keeps the base: it names it in a way we cannot safely strip. */
  reason: 'token' | 'last-base'
}

/** Ancestor typePaths, nearest first: `currency->stackedsix` -> [`currency->stackedsix`, `currency`]. */
function ancestorTypePaths(typePath: string): string[] {
  const parts = typePath.split('->')
  const out: string[] = []
  for (let n = parts.length; n >= 1; n--) out.push(parts.slice(0, n).join('->'))
  return out
}

/**
 * The nearest Hide tier this item could be added to.
 *
 * Removal alone cannot hide anything: it drops the item to a catch-all, and those
 * are usually `Show`. To actually stop seeing an item you must add it to a block
 * that hides it -- and `.filter` has no "except" primitive, so that means an
 * existing Hide block.
 *
 * A destination must already list bases. Appending to a `BaseType` line is safe;
 * *creating* one on a class-rules block would narrow it from "everything of this
 * class" to "only this base" (see addBaseTypeToRawLines). Its other conditions
 * must also match the item, or adding the base would hide nothing.
 *
 * Candidates are searched by walking up the typePath hierarchy so the destination
 * stays topically related -- a 20-stack Chaos Orb sits under
 * `currency->stackedsix`, whose hidden tiers live one level up under `currency`.
 */
export function findHideDestination(
  filter: FilterFile,
  item: PoeItem,
  fromTypePath: string,
  /** The block the item would otherwise land on. A Hide tier only hides anything
   *  if it wins the first-match race, so anything at or after this is useless. */
  beforeIndex: number,
  /** Skip Hide tiers before this block, which would win over it. */
  fromIndex = 0,
): RemovalTarget | null {
  const usable = (block: FilterFile['blocks'][number]): boolean => {
    if (block.visibility !== 'Hide' || block.continue) return false
    // A stack size belongs to one currency.
    if (isStackTier(block)) return false
    if (!block.conditions.some((c) => c.type === 'BaseType')) return false
    const withoutBaseType = { ...block, conditions: block.conditions.filter((c) => c.type !== 'BaseType') }
    return evaluateBlock(withoutBaseType, item).matches
  }

  // Prefer a topically related tier: walk up the typePath hierarchy first.
  for (const typePath of ancestorTypePaths(fromTypePath)) {
    for (let i = fromIndex; i < Math.min(beforeIndex, filter.blocks.length); i++) {
      const block = filter.blocks[i]
      if (block.tierTag?.typePath !== typePath) continue
      if (!usable(block)) continue
      return { blockIndex: i, tierTag: block.tierTag }
    }
  }

  // Otherwise any Hide tier that will do the job. FilterBlade filters carry
  // general-purpose hide lists (a Hide block whose only condition is BaseType)
  // that accept anything -- without this fallback, rare equipment has nowhere to
  // go, because its own typePath is governed by class rules rather than names.
  for (let i = fromIndex; i < Math.min(beforeIndex, filter.blocks.length); i++) {
    const block = filter.blocks[i]
    if (!usable(block)) continue
    return { blockIndex: i, tierTag: block.tierTag }
  }

  return null
}

export interface RemovalPlan {
  /** Tiers the base will be stripped from, in file order. */
  targets: RemovalTarget[]
  /** Tiers that catch the item by name but cannot be stripped. They will keep
   *  catching it, so the outcome is a partial removal. */
  skipped: SkippedTarget[]
  /** The block that still catches the item once every target is stripped, or null
   *  when nothing does (the game then renders it with default styling). */
  landsOn: MatchResult | null
}

/**
 * Work out everything a removal touches.
 *
 * A base is routinely named by several blocks at once -- FilterBlade tiers stacked
 * currency by StackSize, so a Chaos Orb is named by three separate tiers that all
 * match a 20-stack. Stripping only the active one demotes the item by one tier
 * rather than removing it, which is not what "remove from your filter" means.
 *
 * Scope is deliberately "every block that matches THIS item", not "every block
 * naming the base". `Sapphire Ring` appears in blocks gated on `Rarity Unique`;
 * a rare ring must not touch those.
 *
 * Blocks that catch the item without naming it (class rules) are left alone and
 * become the landing spot -- they are the reason removal works at all.
 */
export interface HidePlan extends RemovalPlan {
  /** True when stripping alone leaves the item on a Hide block, so no destination
   *  is needed. Note that landing on *nothing* is not hidden -- the game then
   *  draws the item with default styling. */
  alreadyHidden: boolean
  /** Hide tier to add the base to, or null when none is needed or available. */
  destination: RemovalTarget | null
  /** The tier to flip to `Hide` outright, when it names this base and nothing
   *  else. Takes precedence over `destination`: see `findFlipTarget`. */
  flip: RemovalTarget | null
}

/**
 * The tier the item is on, when that tier names this base and nothing else.
 *
 * Such a tier is not a list the item happens to be in -- it *is* the item, so
 * hiding the item and hiding the tier are the same act. Flipping its visibility
 * beats every other route: no base moves, no other tier is touched, and the
 * change is undone by flipping it back.
 *
 * It also rescues the one case the strip-and-add route cannot handle at all. A
 * tier naming a single base is exactly `checkRemovable`'s `last-base` refusal --
 * the base cannot be stripped without widening the tier to everything its
 * remaining conditions allow. FilterBlade's PoE2 trial coins are this shape:
 * `ItemLevel >= 80` over one base, four bands deep.
 *
 * Note the blast radius is the tier's own definition, not this single item: the
 * 80+ band hides for every Djinn Barya at that level. That is inherent -- the
 * format has no per-item exception -- and it is what makes the tier the right
 * thing to flip.
 */
function findFlipTarget(filter: FilterFile, item: PoeItem, baseType: string): RemovalTarget | null {
  const active = findMatchingBlocks(filter, item).find((m) => m.isFirstMatch)
  if (!active || active.block.visibility === 'Hide') return null
  const named = active.block.conditions.filter((c) => c.type === 'BaseType').flatMap((c) => c.values)
  if (named.length === 0) return null
  const target = baseType.toLowerCase()
  if (!named.every((v) => v.toLowerCase() === target)) return null
  return { blockIndex: active.blockIndex, tierTag: active.block.tierTag }
}

/**
 * Everything required to stop an item being drawn.
 *
 * Two steps, and both are needed in the general case: strip every tier that names
 * the item (otherwise an earlier tier keeps showing it), then add it to a Hide
 * tier that wins the first-match race (otherwise it falls to a catch-all, and
 * those are usually `Show`).
 */
export function planHide(
  filter: FilterFile,
  item: PoeItem,
  baseType: string,
  fromTypePath: string,
  destinationFromIndex = 0,
): HidePlan {
  const plan = planRemoval(filter, item, baseType)
  const alreadyHidden = plan.landsOn?.block.visibility === 'Hide'
  const beforeIndex = plan.landsOn?.blockIndex ?? filter.blocks.length

  // A tier that names only this base is the item, so flipping it is the whole
  // job -- and it is checked first because it needs neither a strip nor a
  // destination, and works on tiers the strip route has to refuse.
  const flip = findFlipTarget(filter, item, baseType)
  if (flip) return { ...plan, alreadyHidden: false, destination: null, flip }

  return {
    ...plan,
    alreadyHidden,
    destination: alreadyHidden
      ? null
      : findHideDestination(filter, item, fromTypePath, beforeIndex, destinationFromIndex),
    flip: null,
  }
}

export function planRemoval(filter: FilterFile, item: PoeItem, baseType: string): RemovalPlan {
  const targets: RemovalTarget[] = []
  const skipped: SkippedTarget[] = []
  const stripped = new Set<number>()

  for (let i = 0; i < filter.blocks.length; i++) {
    const block = filter.blocks[i]
    if (!evaluateBlock(block, item).matches) continue

    const check = checkRemovable(block, baseType)
    if (check.removable) {
      targets.push({ blockIndex: i, tierTag: block.tierTag })
      stripped.add(i)
    } else if (check.reason !== 'not-by-name') {
      skipped.push({ blockIndex: i, tierTag: block.tierTag, reason: check.reason })
    }
    // 'not-by-name' blocks catch it by class rules -- nothing to strip, and they
    // are exactly what the item falls through to.
  }

  let landsOn: MatchResult | null = null
  for (let i = 0; i < filter.blocks.length; i++) {
    const block = filter.blocks[i]
    if (stripped.has(i) || block.continue) continue
    const evaluation = evaluateBlock(block, item)
    if (!evaluation.matches) continue
    landsOn = {
      block,
      blockIndex: i,
      isFirstMatch: true,
      evaluatedConditions: evaluation.evaluatedConditions,
      hasUnknowns: evaluation.hasUnknowns,
    }
    break
  }

  return { targets, skipped, landsOn }
}

/** Block edits that hide an item up to a given stack size. */
export interface StackHidePlan {
  /** Tiers flipped to `Hide`, because they name only this base. */
  flips: RemovalTarget[]
  /** Tiers the base is stripped from. */
  strips: RemovalTarget[]
  /** Hide tiers the base is added to. */
  adds: RemovalTarget[]
}

function applyPlan(filter: FilterFile, baseType: string, plan: StackHidePlan): FilterFile {
  const target = baseType.toLowerCase()
  const blocks = [...filter.blocks]
  for (const { blockIndex: i } of plan.flips) blocks[i] = { ...blocks[i], visibility: 'Hide' }
  for (const { blockIndex: i } of plan.strips) {
    const conditions = blocks[i].conditions.map((c) =>
      c.type === 'BaseType' ? { ...c, values: c.values.filter((v) => v.toLowerCase() !== target) } : c,
    )
    blocks[i] = { ...blocks[i], conditions: conditions.filter((c) => c.type !== 'BaseType' || c.values.length > 0) }
  }
  for (const { blockIndex: i } of plan.adds) {
    const at = blocks[i].conditions.findIndex((c) => c.type === 'BaseType')
    const conditions = blocks[i].conditions.map((c, n) => (n === at ? { ...c, values: [...c.values, baseType] } : c))
    blocks[i] = { ...blocks[i], conditions }
  }
  return { ...filter, blocks }
}

/**
 * Plan hiding every stack of an item up to `maxStack` (`Infinity` for all).
 *
 * FilterBlade gives each stack size its own tier, so hiding the item at one size
 * leaves the others showing. This hides the sizes one at a time against a copy of
 * the filter until none in range shows.
 *
 * Rules the item alone cannot settle, such as gold's low `AreaLevel` tier, are not
 * on the slider. They are hidden too when possible, but never block the rest.
 *
 * Returns null when the range cannot be hidden, or when hiding it would also
 * change a larger stack.
 */
export function planHideStacks(
  filter: FilterFile,
  item: PoeItem,
  baseType: string,
  maxStack: number,
): StackHidePlan | null {
  const base = extendStackHide(filter, filter, item, baseType, maxStack, true)
  if (!base) return null
  // The item's area level is only an endgame default, so drop it here to reach
  // the tiers that apply while levelling.
  const anywhere = { ...item, areaLevel: undefined }
  const wider = extendStackHide(filter, applyPlan(filter, baseType, base), anywhere, baseType, maxStack, false)
  if (!wider || wider.strips.some((s) => base.adds.some((a) => a.blockIndex === s.blockIndex))) return base
  return {
    flips: [...base.flips, ...wider.flips],
    strips: [...base.strips, ...wider.strips],
    adds: [...base.adds, ...wider.adds],
  }
}

/** Hide what still shows in `start`, checking larger stacks against `original`. */
function extendStackHide(
  original: FilterFile,
  start: FilterFile,
  item: PoeItem,
  baseType: string,
  maxStack: number,
  strictUnknowns: boolean,
): StackHidePlan | null {
  const larger = findStackSizeBreakpoints(original, item, strictUnknowns).filter((bp) => bp.min > maxStack)
  // A Hide tier above a larger stack's block would hide that stack too.
  const fromIndex = Math.max(0, ...larger.map((bp) => (bp.activeMatch?.blockIndex ?? -1) + 1))
  const total: StackHidePlan = { flips: [], strips: [], adds: [] }
  let current = start
  let typePath = ''

  // Every pass edits at least one block, so this ends well before the cap.
  for (let pass = 0; pass < 50; pass++) {
    // Largest first: its tiers usually match the smaller stacks as well.
    const showing = findStackSizeBreakpoints(current, item, strictUnknowns)
      .filter((bp) => bp.min <= maxStack && bp.activeMatch?.block.visibility !== 'Hide')
      .pop()
    if (!showing) {
      const unchanged = larger.every((bp) => {
        const sized = { ...item, stackSize: bp.min }
        const now = findMatchingBlocks(current, sized, strictUnknowns).find((m) => m.isFirstMatch)
        return (
          now?.blockIndex === bp.activeMatch?.blockIndex && now?.block.visibility === bp.activeMatch?.block.visibility
        )
      })
      return unchanged ? total : null
    }

    typePath = showing.activeMatch?.block.tierTag?.typePath ?? typePath
    const plan = planHide(current, { ...item, stackSize: showing.min }, baseType, typePath, fromIndex)
    const step: StackHidePlan = plan.flip
      ? { flips: [plan.flip], strips: [], adds: [] }
      : {
          flips: [],
          strips: plan.targets.filter((t) => t.blockIndex !== plan.destination?.blockIndex),
          adds: plan.destination ? [plan.destination] : [],
        }
    if (step.flips.length + step.strips.length + step.adds.length === 0) return null
    // A tier this plan already added the base to cannot also be stripped of it.
    if (step.strips.some((s) => total.adds.some((a) => a.blockIndex === s.blockIndex))) return null

    current = applyPlan(current, baseType, step)
    total.flips.push(...step.flips)
    total.strips.push(...step.strips)
    total.adds.push(...step.adds)
  }
  return null
}

/** What Hide can do at each stack size, or undefined when size makes no difference. */
export function stackHideRanges(filter: FilterFile, item: PoeItem, baseType: string): StackHideRange[] | undefined {
  if (!(item.stackSize > 0)) return undefined
  const breakpoints = findStackSizeBreakpoints(filter, item)
  if (breakpoints.length < 2) return undefined
  return breakpoints.map((bp) => ({
    max: bp.max,
    hidden: bp.activeMatch?.block.visibility === 'Hide',
    canHide: planHideStacks(filter, item, baseType, bp.max) !== null,
  }))
}
