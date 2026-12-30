// What one mod gives each trade site stat: the numbers that go into the min and max boxes. A stat that can't be read
// for certain is left out.

import { flipped, textKey } from './stats.mjs'
import { plain, warmed } from './tags.mjs'

/** A roll, "(20-24)", or a fixed number. The sign can stand before the bracket. */
const ROLL = /([+-])?(?:\((-?[\d.]+)-(-?[\d.]+)\)|(\d+(?:[.,]\d+)*))/g
/** A number of a site text: "#", or one that is part of its wording. */
const SLOT = /([+-])?(#|\d+(?:[.,]\d+)*)/g

const round = (value) => Math.round(value * 10_000) / 10_000 + 0
const toNumber = (digits) => Number(digits.replaceAll(',', ''))

/** tail -> its site texts, one for each wording of its sections */
const textsByTail = warmed((_, index) => {
  const texts = new Map()
  for (const id of index.ids) {
    const tail = id.slice(id.indexOf('.') + 1)
    if (!texts.has(tail)) texts.set(tail, new Set())
    texts.get(tail).add(index.text(id))
  }
  return texts
})

const rollsIn = (line) =>
  [...line.matchAll(ROLL)].map(([, sign, from, to, fixed]) => {
    const ends = fixed ? [toNumber(fixed), toNumber(fixed)] : [Number(from), Number(to)]
    return sign === '-' ? ends.map((end) => -end) : ends
  })

const shown = ([low, high]) => {
  if (low === high) return `${low}`
  // A dash between negative numbers can't be read
  return low < 0 ? `${low} to ${high}` : `${low}–${high}`
}

/** The roll of a site text in mod lines that match it, or nothing. */
function rollOf(lines, siteText, isOpposite) {
  const rolls = rollsIn(lines)
  const slots = [...siteText.matchAll(SLOT)]
  if (rolls.length !== slots.length) return
  const kept = []
  for (const [i, slot] of slots.entries()) {
    const [, sign, number] = slot
    if (number !== '#') {
      // Another number than the site's own is another stat
      if (rolls[i].some((end) => Math.abs(end) !== toNumber(number))) return
      continue
    }
    // Not known whether the box of a "-#" takes the sign
    if (sign === '-') return
    kept.push({ slot, roll: rolls[i] })
  }
  if (!kept.length || kept.length > 2) return
  const [first, second] = kept
  if (second && siteText.slice(first.slot.index + first.slot[0].length, second.slot.index) !== ' to ') return
  const ranges = kept.map(({ roll }) => roll.map((end) => round(isOpposite ? -end : end)).sort((a, b) => a - b))
  // The site filters "Adds # to #" by the average of both
  const [min, max] = [0, 1].map((end) => round(ranges.reduce((sum, range) => sum + range[end], 0) / ranges.length))
  return { min, max, text: ranges.map(shown).join(' · ') }
}

/** tail -> {min, max, text} of the mod. A tail is a site id without its section. */
export function rollsOf(modId, sources, index) {
  const lines = plain(sources.mods[modId]?.text ?? '').split('\n')
  const texts = textsByTail(sources, index)
  const rolls = new Map()
  for (const tail of index.forMod(modId)) {
    const found = []
    for (const siteText of texts.get(tail) ?? []) {
      const key = textKey(siteText)
      const length = siteText.split('\n').length
      for (let start = 0; start + length <= lines.length; start++) {
        const window = lines.slice(start, start + length).join('\n')
        const own = textKey(window)
        if (own === key) found.push(rollOf(window, siteText, false))
        else if (flipped(own) === key) found.push(rollOf(window, siteText, true))
      }
    }
    const [first] = found
    // Every match has to be readable, and all of them the same
    if (first && found.every((roll) => roll?.min === first.min && roll.max === first.max)) rolls.set(tail, first)
  }
  return rolls
}
