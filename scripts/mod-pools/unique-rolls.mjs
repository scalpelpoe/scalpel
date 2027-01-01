// How far each stat of a unique rolls today. packages/trade-extension/src/unique-rolls/types.ts has the shape. A stat with a
// number in doubt is left out.

import { siteIds } from './placed.mjs'
import { rollsOf, rollsOfText } from './rolls.mjs'
import { modsOfUnique } from './rule.mjs'
import { createBaseResolver } from './sources.mjs'

export const ROLLS_SCHEMA = 1

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const round = (value) => Math.round(value * 10_000) / 10_000 + 0
const SECTIONS = ['explicit', 'implicit']

const sum = (rolls) => ({
  min: round(rolls.reduce((total, { min }) => total + min, 0)),
  max: round(rolls.reduce((total, { max }) => total + max, 0)),
  decimals: Math.max(...rolls.map(({ decimals }) => decimals)),
})
const cover = (rolls) => ({
  min: Math.min(...rolls.map(({ min }) => min)),
  max: Math.max(...rolls.map(({ max }) => max)),
  decimals: Math.max(...rolls.map(({ decimals }) => decimals)),
})

/** How fine the numbers of a mod are. From its text, as the average of "Adds # to #" can be finer than any of them. */
const decimalsIn = (text) => Math.max(0, ...[...text.matchAll(/\.(\d+)/g)].map(([, digits]) => digits.length))

/**
 * The roll with an override like "[20,30]" in place of the mod's own. That is in the numbers of the game's stat, which the
 * text can show in another way, so only a mod with one stat that is shown as it is, or as its opposite, can be read.
 */
function overridden(roll, override, { stats = [] }) {
  const [, from, to] = /^\[(-?[\d.]+),(-?[\d.]+)\]$/.exec(override) ?? []
  if (!roll || from === undefined || stats.length !== 1) return
  const [{ min, max }] = stats
  const ends = [Number(from), Number(to)].sort((a, b) => a - b)
  if (roll.min === min && roll.max === max) return { ...roll, min: ends[0], max: ends[1] }
  if (roll.min === -max && roll.max === -min) return { ...roll, min: -ends[1] + 0, max: -ends[0] + 0 }
}

/** `[site id, roll]` of each stat with a number that a line gives. The roll is missing when it can't be read. */
function statsOfLine({ text, isImplicit, override = null }, sources, index) {
  const section = isImplicit ? 'implicit' : 'explicit'
  const isMod = Boolean(sources.mods[text])
  const tails = isMod ? [] : [...index.forLines([text])]
  const ids = isMod ? siteIds(text, [section], sources, index) : tails.flatMap((tail) => index.inSection(section, tail))
  const options = { isLoose: true }
  const rolls = isMod ? rollsOf(text, sources, index, options) : rollsOfText(text, tails, sources, index, options)
  return ids.flatMap((id) => {
    if (!index.text(id).includes('#')) return []
    const own = rolls.get(id.slice(id.indexOf('.') + 1))
    const roll = override ? overridden(own, override, sources.mods[text] ?? {}) : own
    return [[id, roll && { min: roll.min, max: roll.max, decimals: decimalsIn(roll.text) }]]
  })
}

/** Another mod of the item changes what its implicits say, and the blocks have them without it. */
const SCALES_IMPLICITS = /% (increased|reduced) Implicit Modifier magnitudes/

/**
 * Every sum that one item can have of a stat. The game adds up the lines of one stat. An item has those without a variant,
 * and one variant of each group: `all` has what each group can pick from.
 */
function sumsOf(found, all) {
  const always = found.filter((line) => !line.variants)
  let picks = [{ lines: always, variants: [] }]
  for (const [group, variants] of all) {
    const inGroup = found.filter((line) => line.variants && (line.groups ?? [0]).includes(group))
    if (!inGroup.length) continue
    const withStat = [...new Set(inGroup.flatMap((line) => line.variants))]
    const options = withStat.map((variant) => ({
      variant,
      lines: inGroup.filter((line) => line.variants.includes(variant)),
    }))
    const without = [...variants].some((variant) => !withStat.includes(variant)) ? picks : []
    picks = [
      ...without,
      ...picks.flatMap((pick) =>
        options
          // Two groups can have the same variants, and then an item has two of them
          .filter(({ variant }) => !pick.variants.includes(variant))
          .map(({ variant, lines }) => ({ lines: [...pick.lines, ...lines], variants: [...pick.variants, variant] })),
      ),
    ]
  }
  // An item without the stat says nothing about its range
  return picks.filter(({ lines }) => lines.length).map(({ lines }) => sum(lines.map(({ roll }) => roll)))
}

/** site id -> roll, or null where it isn't certain, of one block of Path of Building. */
function rollsOfBlock({ name, lines, hasBaseImplicits, variants }, { baseOf, resolve }, sources, index) {
  const { bases } = resolve({ name, base: '', lines: lines.map(({ text }) => text) })
  // PoE1's blocks list them, and some of PoE2's do too
  const listed = new Set(lines.filter(({ isImplicit }) => isImplicit).map(({ text }) => text))
  const ofBases =
    sources.game === 'poe2' && hasBaseImplicits
      ? bases.flatMap((base, at) =>
          (baseOf.get(base)?.implicits ?? [])
            .filter((text) => !listed.has(text))
            // The item has one of its bases
            .map((text) => ({ text, isImplicit: true, override: null, variants: [at], groups: ['base'] })),
        )
      : []

  const all = new Map([['base', new Set(bases.keys())]])
  for (const line of lines) {
    for (const group of line.variants ? (line.groups ?? [0]) : []) {
      // Without a group, the item picks from all of them
      if (!all.has(group)) all.set(group, new Set(line.groups ? [] : variants))
      for (const variant of line.variants) all.get(group).add(variant)
    }
  }
  const isScaled = lines.some(({ text }) => SCALES_IMPLICITS.test(sources.mods[text]?.text ?? text))
  const found = [...lines, ...ofBases].flatMap((line) =>
    statsOfLine(line, sources, index).map(([id, roll]) => ({
      ...line,
      id,
      roll: isScaled && line.isImplicit ? undefined : roll,
    })),
  )
  return new Map(
    [...Map.groupBy(found, ({ id }) => id)].map(([id, ofStat]) => [
      id,
      ofStat.every(({ roll }) => roll) ? cover(sumsOf(ofStat, all)) : null,
    ]),
  )
}

/** Adds the rolls of another block, or of another mod that the unique can have: the range is over all of them. */
function widen(known, more) {
  for (const [id, roll] of more) {
    const old = known.get(id)
    known.set(id, known.has(id) ? old && roll && cover([old, roll]) : roll)
  }
}

/**
 * The mods that Path of Building has no line for: those of the uniques it writes in code, the pools of random ones and the
 * Foulborn ones.
 */
function otherRolls(unique, sources, index) {
  const found = new Map()
  for (const [modId] of modsOfUnique(unique, sources, index)) {
    widen(found, statsOfLine({ text: modId, isImplicit: false }, sources, index))
  }
  return found
}

/**
 * @returns {{file: object, report: {unread: string[]}}} the file to write, and the stats that are left out, as "unique:
 *   stat". A stat that doesn't roll is no loss, and isn't in either.
 */
export function packRolls(sources, index) {
  const baseOf = new Map(Object.values(sources.baseItems).map((base) => [base.name, base]))
  const using = { baseOf, resolve: createBaseResolver(baseOf.keys()) }
  const byName = new Map()
  for (const block of sources.currentUniques) {
    const rolls = rollsOfBlock(block, using, sources, index)
    if (byName.has(block.name)) widen(byName.get(block.name), rolls)
    else byName.set(block.name, rolls)
  }
  const inBlocks = new Map(sources.currentUniques.map(({ name, lines }) => [name, lines]))
  const known = Map.groupBy(sources.uniques, ({ name }) => name)
  for (const [name, all] of known) {
    const rolls = byName.get(name) ?? new Map()
    // A line of an old version is no other mod
    const old = new Set(inBlocks.has(name) ? all.flatMap(({ lines }) => lines) : [])
    const others = new Map()
    for (const unique of all) {
      widen(others, otherRolls({ ...unique, lines: unique.lines.filter((line) => !old.has(line)) }, sources, index))
    }
    for (const [id, roll] of others) if (!rolls.has(id)) rolls.set(id, roll)
    byName.set(name, rolls)
  }

  const unread = []
  const rolling = [...byName].flatMap(([name, rolls]) => {
    const kept = [...rolls].filter(([id, roll]) => {
      if (!roll) unread.push(`${name}: ${index.text(id).replace(/\n/g, ' / ')}`)
      return roll && roll.min < roll.max && SECTIONS.includes(id.slice(0, id.indexOf('.')))
    })
    return kept.length ? [[name, kept.sort(([a], [b]) => byText(a, b))]] : []
  })
  const stats = [...new Set(rolling.flatMap(([, rolls]) => rolls.map(([id]) => id)))].sort(byText)
  const positions = new Map(stats.map((id, at) => [id, at]))
  const uniques = rolling
    .sort(([a], [b]) => byText(a, b))
    .map(([name, rolls]) => [
      name,
      Object.fromEntries(
        rolls.map(([id, { min, max, decimals }]) => [positions.get(id), decimals ? [min, max, decimals] : [min, max]]),
      ),
    ])
  return { file: { schemaVersion: ROLLS_SCHEMA, stats, uniques: Object.fromEntries(uniques) }, report: { unread } }
}

const countsOf = ({ stats, uniques }) => ({
  uniques: Object.keys(uniques).length,
  stats: stats.length,
  rolls: Object.values(uniques).reduce((total, rolls) => total + Object.keys(rolls).length, 0),
})

/** One line for each count that is over 10% lower than in the last file. Without one there is nothing to compare. */
export function findRollLosses(last, next) {
  if (!last) return []
  const before = countsOf(last)
  const after = countsOf(next)
  return Object.keys(before)
    .filter((kind) => after[kind] < before[kind] * 0.9)
    .map((kind) => `${kind}: ${before[kind]} last time, ${after[kind]} now`)
}
