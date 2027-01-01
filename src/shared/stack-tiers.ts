import type { FilterBlock } from './contracts/items'

/** typePath family of the stack sizes a player adds in Scalpel. FilterBlade does
 *  not use this name, so it is what marks a block as ours. */
export const STACK_FAMILY = 'currency->scalpelstacks'

/** `currency` tiers a stack size can take its look from, best first. */
export const STACK_LOOK_TIERS = ['s', 'a', 'b', 'c', 'd', 'e'] as const

export function isStackTier(block: Pick<FilterBlock, 'tierTag'>): boolean {
  return block.tierTag?.typePath.startsWith(`${STACK_FAMILY}->`) ?? false
}

/** The optional lower range ends just before its StackSize boundary. */
export function isSmallStackTier(block: Pick<FilterBlock, 'tierTag'>): boolean {
  return isStackTier(block) && block.tierTag?.tier === 'small'
}
