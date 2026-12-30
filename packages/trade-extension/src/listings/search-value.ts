import type { ListingMod } from './types'

export interface Roll {
  min: number
  max: number
}

export interface SearchValue {
  min?: number
  max?: number
}

/** A number, or the "#" that a site text has in its place. */
const NUMBER = /([+-])?(#|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g
const OPPOSITE = /\b(?:reduced|less|slower)\b/i

const round = (value: number) => Math.round(value * 10_000) / 10_000 + 0
const toNumber = (digits: string) => Number(digits.replaceAll(',', ''))

/** The rolls of every mod in the line: "+75 to maximum Mana" can be two mods. */
export const rollsOf = (mod: ListingMod): Roll[][] => mod.allMagnitudes ?? (mod.magnitudes ? [mod.magnitudes] : [])

/** What the site compares with min and max: it takes the average of "Adds # to #". */
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * The min for a search for this mod or a better roll of its tier: the lowest roll, or the item's own number when that
 * is lower or there is no range. A negative one gives a max. `siteText` is the site's text of the stat, whose "#" say
 * which numbers count. Empty when that isn't certain.
 */
export function searchValue(itemText: string, siteText: string, rolls: Roll[][]): SearchValue {
  const slots = [...siteText.matchAll(NUMBER)]
  const numbers = [...itemText.matchAll(NUMBER)]
  if (slots.length !== numbers.length) return {}
  // "18% reduced" where the site says "increased"
  const isOpposite = OPPOSITE.test(itemText) !== OPPOSITE.test(siteText)
  const own: number[] = []
  const at: RegExpExecArray[] = []
  for (const [i, slot] of slots.entries()) {
    const [, sign, digits] = numbers[i]
    const number = toNumber(digits)
    if (slot[2] !== '#') {
      // Part of the wording, as in "for 4 seconds". With another number it is another stat.
      if (number !== toNumber(slot[2])) return {}
      continue
    }
    // Not known whether the box of a "-#" takes the sign
    if (slot[1] === '-') return {}
    own.push((sign === '-') === isOpposite ? number : -number)
    at.push(slot)
  }
  if (own.length === 0 || own.length > 2) return {}
  if (own.length === 2 && siteText.slice(at[0].index + at[0][0].length, at[1].index) !== ' to ') return {}
  const value = average(own)

  let low = 0
  let high = 0
  for (const mod of rolls) {
    if (mod.length !== own.length) return fromOne(value)
    low += average(mod.map((roll) => Math.min(roll.min, roll.max)))
    high += average(mod.map((roll) => Math.max(roll.min, roll.max)))
  }
  if (rolls.length === 0) return fromOne(value)
  // The site's "reduced" stats can have ranges in either direction, and one that crosses zero doesn't say which.
  if (low < 0 && high > 0 && OPPOSITE.test(itemText)) return {}
  if ((value > 0 && high < 0) || (value < 0 && low > 0)) {
    // The site's "reduced" stats can have negative ranges. Any other clash is not understood.
    if (!OPPOSITE.test(itemText)) return {}
    ;[low, high] = [-high, -low]
  }
  return high < 0 ? { max: round(Math.max(high, value)) } : { min: round(Math.min(low, value)) }
}

const fromOne = (value: number): SearchValue => (value < 0 ? { max: round(value) } : { min: round(value) })
