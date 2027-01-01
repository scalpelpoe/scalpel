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

/**
 * Without what the site words in its own way: "gain (1-3) Charges" is "gain # Charge" there, and "Chance to Block" has
 * "(Shields)" behind it. Two stats of one mod can't differ by that alone.
 */
const loosely = (key) =>
  key
    .replace(/ \((shields|staves)\)$/, '')
    .replace(/\bapplies its\b/g, 'apply their')
    .replace(/s\b/g, '')

/**
 * tail -> {min, max, text} of the mod. A tail is a site id without its section. `isLoose` also takes a line that only
 * differs from the site's text as in `loosely`.
 */
export const rollsOf = (modId, sources, index, options) =>
  rollsOfText(sources.mods[modId]?.text ?? '', index.forMod(modId), sources, index, options)

/** The same for the text of a mod, and the tails that it gives. */
export function rollsOfText(text, tails, sources, index, { isLoose = false } = {}) {
  const lines = plain(text).split('\n')
  const texts = textsByTail(sources, index)
  const rolls = new Map()
  for (const tail of tails) {
    const exact = readRolls(lines, texts.get(tail), (key) => key)
    const found = exact.length || !isLoose ? exact : readRolls(lines, texts.get(tail), loosely)
    const [first] = found
    // Every match has to be readable, and all of them the same
    if (first && found.every((roll) => roll?.min === first.min && roll.max === first.max)) rolls.set(tail, first)
  }
  return rolls
}

/** What each match of a site text in the lines gives, as rollOf has it. */
function readRolls(lines, siteTexts = new Set(), normal) {
  const found = []
  for (const siteText of siteTexts) {
    const key = normal(textKey(siteText))
    const length = siteText.split('\n').length
    for (let start = 0; start + length <= lines.length; start++) {
      const window = lines.slice(start, start + length).join('\n')
      const own = textKey(window)
      if (normal(own) === key) found.push(rollOf(window, siteText, false))
      else if (normal(flipped(own)) === key) found.push(rollOf(window, siteText, true))
    }
  }
  return found
}
