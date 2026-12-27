import type { StackHideRange } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'

export interface StackHideChoice {
  /** Largest stack to hide; `Infinity` for all. */
  maxStack: number
  label: string
}

/**
 * The hide choices for an item tiered by stack size: everything up to the size
 * selected on the slider, and all stacks. Never one per size, because small
 * stacks are the clutter and hiding a size while a smaller one shows helps nobody.
 */
export function stackHideChoices(ranges: StackHideRange[], selected: number): StackHideChoice[] {
  const choices: StackHideChoice[] = []
  const last = ranges.length - 1
  const range = ranges[selected]
  if (range && selected < last && range.canHide && ranges.slice(0, selected + 1).some((r) => !r.hidden)) {
    choices.push({ maxStack: range.max, label: m.removeitem_hide_up_to({ max: range.max }) })
  }
  if (ranges[last].canHide && ranges.some((r) => !r.hidden)) {
    choices.push({ maxStack: Infinity, label: m.removeitem_hide_all_stacks() })
  }
  return choices
}
