import { describe, it, expect } from 'vitest'
import { buildWaystoneRegex, type WaystoneQuantities } from './waystone-engine'
import { generateBoundedValueRegex, generateNumberRegex } from './waystone-number-regex'
import { generateWaystoneRegex } from './__fixtures__/poe2re/WaystoneResult'
import type { SelectOption } from './__fixtures__/poe2re/SelectOption'
import type { Settings } from './__fixtures__/poe2re/Settings'
import { getWaystoneMods, WAYSTONE_MODS } from '@shared/data/regex/waystone-mods'

/**
 * Parity tests against poe2.re's reference implementation. We import poe2.re's
 * `generateWaystoneRegex` (copied verbatim into __fixtures__/poe2re/) and run
 * matched inputs through both engines, asserting the output strings are equal.
 *
 * This is the empirical-validation approach: rather than hand-tracing expected
 * regex outputs, we compare ours to theirs directly. Any future drift caused by
 * upstream changes or our own refactors gets caught here.
 *
 * Test descending ranges and maxima that aren't multiples of ten directly.
 * The reference assumes ascending endpoints and rounds both bounds down.
 */

// ----- helpers ---------------------------------------------------------------

/** Build a poe2.re-shaped Settings object with overrides. Sensible defaults
 *  match poe2.re's `defaultSettings.waystone` so untouched flags don't perturb
 *  the comparison. */
function makeSettings(overrides: {
  tierMin?: number
  tierMax?: number
  corrupted?: boolean
  uncorrupted?: boolean
  rarityNormal?: boolean
  rarityMagic?: boolean
  rarityRare?: boolean
  revivesMin?: number
  revivesMax?: number
  delirious?: boolean
  anyPack?: boolean
  packSize?: number | null
  monsterEffectiveness?: number | null
  monsterRarity?: number | null
  itemRarity?: number | null
  dropChance?: number | null
  prefixSelectType?: 'any' | 'all'
  prefixIds?: number[]
  suffixIds?: number[]
  wantValues?: Record<number, number>
  avoidValues?: Record<number, number>
  round10?: boolean
  over100?: boolean
  customText?: string
}): Settings {
  const allMods = WAYSTONE_MODS
  const prefixes: SelectOption[] = allMods
    .filter((m) => m.affix === 'PREFIX')
    .map((m) => ({
      name: m.text,
      value: overrides.wantValues?.[m.id] ?? null,
      isSelected: (overrides.prefixIds ?? []).includes(m.id),
      ranges: m.ranges,
      regex: m.regex,
    }))
  const suffixes: SelectOption[] = allMods
    .filter((m) => m.affix === 'SUFFIX')
    .map((m) => ({
      name: m.text,
      value: overrides.avoidValues?.[m.id] ?? null,
      isSelected: (overrides.suffixIds ?? []).includes(m.id),
      ranges: m.ranges,
      regex: m.regex,
    }))
  return {
    waystone: {
      resultSettings: { customText: overrides.customText ?? '', autoCopy: false },
      tier: { min: overrides.tierMin ?? 1, max: overrides.tierMax ?? 16 },
      rarity: {
        corrupted: overrides.corrupted ?? false,
        uncorrupted: overrides.uncorrupted ?? false,
      },
      revives: {
        min: overrides.revivesMin ?? 0,
        max: overrides.revivesMax ?? 6,
      },
      rarityFilter: {
        normal: overrides.rarityNormal ?? false,
        magic: overrides.rarityMagic ?? false,
        rare: overrides.rarityRare ?? false,
      },
      modifier: {
        over100: overrides.over100 ?? false,
        round10: overrides.round10 ?? false,
        // Drop chance moved to the "Quantity & yield" quantifiers; the fixture's legacy
        // dropOverX path is kept off so parity covers only what the engine still emits here.
        dropOverX: false,
        dropOverValue: 100,
        delirious: overrides.delirious ?? false,
        anyPack: overrides.anyPack ?? false,
        prefixSelectType: overrides.prefixSelectType ?? 'any',
        prefixes,
        suffixes,
      },
    },
    vendor: undefined as never,
    tablet: {
      resultSettings: { customText: '', autoCopy: false },
      rarity: { normal: false, magic: false, rare: false },
      type: {
        irradiated: false,
        ritual: false,
        delirium: false,
        breach: false,
        abyss: false,
        temple: false,
        overseer: false,
        expedition: false,
      },
      modifier: { usesRemaining: false, numUsesRemaining: 1, affixes: [], affixSelectType: 'any', round10: false },
    },
  }
}

/** Run the equivalent inputs through our engine. */
function ours(overrides: Parameters<typeof makeSettings>[0], lang: 'en' | 'tr' = 'en'): string {
  return buildWaystoneRegex({
    lang,
    mods: getWaystoneMods(lang),
    tier: { min: overrides.tierMin ?? 1, max: overrides.tierMax ?? 16 },
    corruption: {
      corrupted: overrides.corrupted ?? false,
      uncorrupted: overrides.uncorrupted ?? false,
    },
    rarity: {
      normal: overrides.rarityNormal ?? false,
      magic: overrides.rarityMagic ?? false,
      rare: overrides.rarityRare ?? false,
    },
    revives: {
      min: overrides.revivesMin ?? 0,
      max: overrides.revivesMax ?? 6,
    },
    qualifiers: {
      delirious: overrides.delirious ?? false,
      anyPack: overrides.anyPack ?? false,
    },
    quantities: {
      packSize: overrides.packSize ?? null,
      monsterEffectiveness: overrides.monsterEffectiveness ?? null,
      monsterRarity: overrides.monsterRarity ?? null,
      itemRarity: overrides.itemRarity ?? null,
      dropChance: overrides.dropChance ?? null,
    },
    selections: {
      want: new Set(overrides.prefixIds ?? []),
      avoid: new Set(overrides.suffixIds ?? []),
      wantMode: overrides.prefixSelectType ?? 'any',
      wantValues: overrides.wantValues ?? {},
      avoidValues: overrides.avoidValues ?? {},
    },
    round10: overrides.round10 ?? false,
    over100: overrides.over100 ?? false,
    customText: overrides.customText,
  })
}

function theirs(overrides: Parameters<typeof makeSettings>[0]): string {
  return generateWaystoneRegex(makeSettings(overrides))
}

// ----- mod id lookups (so test cases stay readable) --------------------------

function findId(textIncludes: string, affix: 'PREFIX' | 'SUFFIX'): number {
  const m = WAYSTONE_MODS.find(
    (mod) => mod.affix === affix && mod.text.toLowerCase().includes(textIncludes.toLowerCase()),
  )
  if (!m) throw new Error(`No ${affix} mod containing "${textIncludes}"`)
  return m.id
}

// The first four constant names are historical labels for two prefixes and two suffixes.
const FIRE = findId('Extra Fire', 'PREFIX')
const ENFEEBLE = findId('Extra Cold', 'PREFIX')
const BLEEDING = findId('maximum Player Resistances', 'SUFFIX')
const STUN = findId('less effect of Curses', 'SUFFIX')
const MONSTER_LIFE = findId('more Monster Life', 'PREFIX')
const MONSTER_RES = findId('Monster Elemental Resistances', 'SUFFIX')

// ----- parity table ----------------------------------------------------------

interface Case {
  label: string
  args: Parameters<typeof makeSettings>[0]
}

const CASES: Case[] = [
  // Empty / no-op cases
  { label: 'all defaults (no filter)', args: {} },
  { label: 'full tier 1-16 is no-op', args: { tierMin: 1, tierMax: 16 } },
  { label: 'tier 0/0 is no-op', args: { tierMin: 0, tierMax: 0 } },

  // Tier slicing
  { label: 'tier 2-16 (user example)', args: { tierMin: 2, tierMax: 16, prefixIds: [FIRE, ENFEEBLE] } },
  { label: 'tier 1-10 (no over-10 chunk)', args: { tierMin: 1, tierMax: 10 } },
  { label: 'tier 5-10 (single under-10 range)', args: { tierMin: 5, tierMax: 10 } },
  { label: 'tier 12-15 (only over-10 chunk)', args: { tierMin: 12, tierMax: 15 } },
  { label: 'tier 16-16 (single value)', args: { tierMin: 16, tierMax: 16 } },
  { label: 'tier 8-9 (two-value under-10)', args: { tierMin: 8, tierMax: 9 } },
  { label: 'tier 7-13 (spans the boundary)', args: { tierMin: 7, tierMax: 13 } },

  // Corruption
  { label: 'corrupted only', args: { corrupted: true } },
  { label: 'uncorrupted only', args: { uncorrupted: true } },
  { label: 'both corruption (no-op)', args: { corrupted: true, uncorrupted: true } },

  // Rarity filter (normal/magic/rare)
  { label: 'rarity normal only', args: { rarityNormal: true } },
  { label: 'rarity magic + rare', args: { rarityMagic: true, rarityRare: true } },
  { label: 'rarity all three (no-op)', args: { rarityNormal: true, rarityMagic: true, rarityRare: true } },

  // Revives
  { label: 'revives 0..6 is inert', args: { revivesMin: 0, revivesMax: 6 } },
  { label: 'revives min 2 max 6', args: { revivesMin: 2, revivesMax: 6 } },
  { label: 'revives exactly 3..3', args: { revivesMin: 3, revivesMax: 3 } },
  { label: 'revives 2..3', args: { revivesMin: 2, revivesMax: 3 } },

  // Prefixes (any vs all)
  { label: 'one prefix any', args: { prefixIds: [FIRE], prefixSelectType: 'any' } },
  { label: 'two prefixes any', args: { prefixIds: [FIRE, ENFEEBLE], prefixSelectType: 'any' } },
  { label: 'one prefix all', args: { prefixIds: [FIRE], prefixSelectType: 'all' } },
  { label: 'two prefixes all', args: { prefixIds: [FIRE, ENFEEBLE], prefixSelectType: 'all' } },

  // Suffixes
  { label: 'one suffix', args: { suffixIds: [BLEEDING] } },
  { label: 'two suffixes', args: { suffixIds: [BLEEDING, STUN] } },

  // Mixed prefix + suffix
  {
    label: 'prefix + suffix any',
    args: { prefixIds: [FIRE], suffixIds: [BLEEDING], prefixSelectType: 'any' },
  },
  {
    label: 'prefix + suffix all',
    args: { prefixIds: [FIRE, ENFEEBLE], suffixIds: [BLEEDING], prefixSelectType: 'all' },
  },

  // goodSpecial qualifiers (any/all variants)
  { label: 'delirious only', args: { delirious: true } },
  { label: 'anyPack only', args: { anyPack: true } },
  {
    label: 'all goodSpecial any',
    args: { delirious: true, anyPack: true, prefixSelectType: 'any' },
  },
  {
    label: 'all goodSpecial all',
    args: { delirious: true, anyPack: true, prefixSelectType: 'all' },
  },
  {
    label: 'goodSpecial + prefix any',
    args: { delirious: true, prefixIds: [FIRE], prefixSelectType: 'any' },
  },
  {
    label: 'goodSpecial + prefix all',
    args: { delirious: true, anyPack: true, prefixIds: [FIRE, ENFEEBLE], prefixSelectType: 'all' },
  },

  // Combined kitchen sink
  {
    label: 'tier + rarity + good + bad + special (any)',
    args: {
      tierMin: 5,
      tierMax: 12,
      corrupted: true,
      delirious: true,
      anyPack: true,
      prefixIds: [FIRE, ENFEEBLE],
      suffixIds: [BLEEDING, STUN],
      prefixSelectType: 'any',
    },
  },
  {
    label: 'tier + rarity + good + bad + special (all)',
    args: {
      tierMin: 4,
      tierMax: 11,
      uncorrupted: true,
      delirious: true,
      prefixIds: [FIRE],
      suffixIds: [BLEEDING],
      prefixSelectType: 'all',
    },
  },

  // Custom text
  { label: 'custom text only', args: { customText: 'foo' } },
  { label: 'custom text + tier', args: { tierMin: 2, tierMax: 16, customText: 'bar' } },

  // Use ascending ranges for parity, with maxima divisible by 10 for rounded cases.
  { label: 'prefix value 5 (any)', args: { prefixIds: [FIRE], wantValues: { [FIRE]: 5 } } },
  { label: 'prefix value 12 raw', args: { prefixIds: [FIRE], wantValues: { [FIRE]: 12 } } },
  {
    label: 'prefix value 12 round10',
    args: { prefixIds: [MONSTER_LIFE], wantValues: { [MONSTER_LIFE]: 12 }, round10: true },
  },
  { label: 'prefix value 24 (range max)', args: { prefixIds: [FIRE], wantValues: { [FIRE]: 24 } } },
  {
    label: 'two prefixes values (all)',
    args: { prefixIds: [FIRE, ENFEEBLE], wantValues: { [FIRE]: 20, [ENFEEBLE]: 10 }, prefixSelectType: 'all' },
  },
  { label: 'suffix value 27', args: { suffixIds: [MONSTER_RES], avoidValues: { [MONSTER_RES]: 27 } } },
  {
    label: 'prefix + suffix values (any) round10',
    args: {
      prefixIds: [MONSTER_LIFE],
      suffixIds: [MONSTER_RES],
      wantValues: { [MONSTER_LIFE]: 15 },
      avoidValues: { [MONSTER_RES]: 28 },
      round10: true,
    },
  },
]

describe('waystone-engine: bounded value(min-max) matching', () => {
  it('avoids stronger maximum resistance penalties even at the lowest selectable roll', () => {
    const id = findId('maximum Player Resistances', 'SUFFIX')
    const result = ours({ suffixIds: [id], avoidValues: { [id]: 3 } })
    expect(result).toMatch(/^"!.+"$/)
    const excluded = new RegExp(result.slice(2, -1), 'i')
    expect(excluded.test('-3(10-3)% maximum Player Resistances')).toBe(true)
    expect(excluded.test('-10(10-3)% maximum Player Resistances')).toBe(true)
  })

  it('rounds a wanted minimum down without losing the highest flask penalty', () => {
    const id = findId('reduced Flask Charges', 'SUFFIX')
    const result = ours({ prefixIds: [id], wantValues: { [id]: 32 }, round10: true })
    const wanted = new RegExp(result.slice(1, -1), 'i')
    expect(wanted.test('Players gain 29(35-20)% reduced Flask Charges')).toBe(false)
    expect(wanted.test('Players gain 30(35-20)% reduced Flask Charges')).toBe(true)
    expect(wanted.test('Players gain 35(35-20)% reduced Flask Charges')).toBe(true)
  })

  it('also keeps the upper end of an ascending range when rounding', () => {
    const result = ours({ prefixIds: [FIRE], wantValues: { [FIRE]: 12 }, round10: true })
    const wanted = new RegExp(result.slice(1, -1), 'i')
    expect(wanted.test('Monsters deal 9(5-24)% of Damage as Extra Fire')).toBe(false)
    expect(wanted.test('Monsters deal 10(5-24)% of Damage as Extra Fire')).toBe(true)
    expect(wanted.test('Monsters deal 24(5-24)% of Damage as Extra Fire')).toBe(true)
  })

  it('value-bearing mod emits a bounded range anchored on the range paren', () => {
    const fireMod = WAYSTONE_MODS.find((m) => m.id === FIRE)!
    const result = buildWaystoneRegex({
      mods: WAYSTONE_MODS,
      tier: { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: { normal: false, magic: false, rare: false },
      revives: { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities: {
        packSize: null,
        monsterEffectiveness: null,
        monsterRarity: null,
        itemRarity: null,
        dropChance: null,
      },
      selections: {
        want: new Set([FIRE]),
        avoid: new Set(),
        wantMode: 'any',
        wantValues: { [FIRE]: 15 },
        avoidValues: {},
      },
      round10: false,
      over100: false,
    })
    const expectedRange = generateBoundedValueRegex('15', String(fireMod.ranges[0][1]), false, false)
    expect(result).toBe(`"${expectedRange}.*${fireMod.regex}"`)
  })

  it('value on a rangeless mod is ignored', () => {
    // Rangeless mods exist in the vendor data (ranges: []), but the picker's
    // waystoneRangeHint gate hides the value input for them, so the engine guard is
    // only reachable via stale persisted values -- construct one to exercise it.
    const rangelessMod = { ...WAYSTONE_MODS.find((m) => m.id === FIRE)!, id: 999999, ranges: [] }
    const result = buildWaystoneRegex({
      mods: [rangelessMod],
      tier: { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: { normal: false, magic: false, rare: false },
      revives: { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities: {
        packSize: null,
        monsterEffectiveness: null,
        monsterRarity: null,
        itemRarity: null,
        dropChance: null,
      },
      selections: {
        want: new Set([999999]),
        avoid: new Set(),
        wantMode: 'any',
        wantValues: { 999999: 25 },
        avoidValues: {},
      },
      round10: false,
      over100: false,
    })
    expect(result).toBe(`"${rangelessMod.regex}"`)
  })

  it('over100 widens the scalar fallback for an out-of-range value', () => {
    const fireMod = WAYSTONE_MODS.find((m) => m.id === FIRE)!
    // 30 exceeds FIRE's range max (24), so generateBoundedValueRegex falls back to
    // the scalar generateNumberRegex, where over100 still applies (documented
    // deviation from upstream in waystone-number-regex.ts). Only 10-99 (2-digit)
    // scalar values get the over100 widening; 3-digit inputs use a different branch.
    const withOver100 = generateBoundedValueRegex('30', String(fireMod.ranges[0][1]), false, true)
    const withoutOver100 = generateBoundedValueRegex('30', String(fireMod.ranges[0][1]), false, false)
    expect(withOver100).not.toBe(withoutOver100)
  })
})

describe('waystone-engine: affix-agnostic selection', () => {
  it('SUFFIX mod in want set appears in the positive (non-negated) output', () => {
    const bleedingMod = WAYSTONE_MODS.find((m) => m.id === BLEEDING)!
    const result = buildWaystoneRegex({
      mods: WAYSTONE_MODS,
      tier: { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: { normal: false, magic: false, rare: false },
      revives: { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities: {
        packSize: null,
        monsterEffectiveness: null,
        monsterRarity: null,
        itemRarity: null,
        dropChance: null,
      },
      selections: {
        want: new Set([BLEEDING]),
        avoid: new Set(),
        wantMode: 'any',
        wantValues: {},
        avoidValues: {},
      },
      round10: false,
      over100: false,
    })
    // Should appear inside the quoted positive group, not the negated "!..." group.
    expect(result).toContain(`"${bleedingMod.regex}"`)
    expect(result).not.toMatch(new RegExp(`!.*${bleedingMod.regex}`))
  })

  it('PREFIX mod in avoid set appears in the negated "!..." group', () => {
    const fireMod = WAYSTONE_MODS.find((m) => m.id === FIRE)!
    const result = buildWaystoneRegex({
      mods: WAYSTONE_MODS,
      tier: { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: { normal: false, magic: false, rare: false },
      revives: { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities: {
        packSize: null,
        monsterEffectiveness: null,
        monsterRarity: null,
        itemRarity: null,
        dropChance: null,
      },
      selections: {
        want: new Set(),
        avoid: new Set([FIRE]),
        wantMode: 'any',
        wantValues: {},
        avoidValues: {},
      },
      round10: false,
      over100: false,
    })
    // Should appear as "!<token>" in the negated group
    expect(result).toContain(`"!${fireMod.regex}"`)
  })
})

describe('waystone-engine: Quantity & yield quantifiers', () => {
  const noQuant: WaystoneQuantities = {
    packSize: null,
    monsterEffectiveness: null,
    monsterRarity: null,
    itemRarity: null,
    dropChance: null,
  }
  const build = (quantities: WaystoneQuantities): string =>
    buildWaystoneRegex({
      mods: WAYSTONE_MODS,
      tier: { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: { normal: false, magic: false, rare: false },
      revives: { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities,
      selections: { want: new Set(), avoid: new Set(), wantMode: 'any', wantValues: {}, avoidValues: {} },
      round10: false,
      over100: false,
    })

  it('emits each field with its token + number-regex + %', () => {
    expect(build({ ...noQuant, packSize: 50 })).toBe(`"ack siz.*${generateNumberRegex('50', false, false)}%"`)
    expect(build({ ...noQuant, monsterEffectiveness: 30 })).toBe(
      `"ffectiv.*${generateNumberRegex('30', false, false)}%"`,
    )
    expect(build({ ...noQuant, monsterRarity: 25 })).toBe(`"er rar.*${generateNumberRegex('25', false, false)}%"`)
    expect(build({ ...noQuant, itemRarity: 40 })).toBe(`"m rar.*${generateNumberRegex('40', false, false)}%"`)
    expect(build({ ...noQuant, dropChance: 200 })).toBe(`"p c.*${generateNumberRegex('200', false, false)}%"`)
  })

  it('emits set fields in token order and skips 0/null', () => {
    const out = build({ ...noQuant, packSize: 50, monsterRarity: 25 })
    expect(out).toBe(
      `"ack siz.*${generateNumberRegex('50', false, false)}%" "er rar.*${generateNumberRegex('25', false, false)}%"`,
    )
  })

  it('produces no quantifier parts when all are unset', () => {
    expect(build(noQuant)).toBe('')
  })

  it('honors the over100 toggle (3-digit rolls match a 2-digit threshold)', () => {
    const out = buildWaystoneRegex({
      mods: WAYSTONE_MODS,
      tier: { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: { normal: false, magic: false, rare: false },
      revives: { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities: { ...noQuant, monsterRarity: 50 },
      selections: { want: new Set(), avoid: new Set(), wantMode: 'any', wantValues: {}, avoidValues: {} },
      round10: false,
      over100: true,
    })
    expect(out).toBe(`"er rar.*${generateNumberRegex('50', false, true)}%"`)
    // over100=true must widen vs over100=false for a 10-99 threshold.
    expect(generateNumberRegex('50', false, true)).not.toBe(generateNumberRegex('50', false, false))
  })
})

describe('waystone-engine: rarity + revives ordering and inert bounds', () => {
  const build = (over: {
    tier?: { min: number; max: number }
    rarity?: { normal: boolean; magic: boolean; rare: boolean }
    revives?: { min: number; max: number }
  }): string =>
    buildWaystoneRegex({
      mods: WAYSTONE_MODS,
      tier: over.tier ?? { min: 1, max: 16 },
      corruption: { corrupted: false, uncorrupted: false },
      rarity: over.rarity ?? { normal: false, magic: false, rare: false },
      revives: over.revives ?? { min: 0, max: 6 },
      qualifiers: { delirious: false, anyPack: false },
      quantities: {
        packSize: null,
        monsterEffectiveness: null,
        monsterRarity: null,
        itemRarity: null,
        dropChance: null,
      },
      selections: { want: new Set(), avoid: new Set(), wantMode: 'any', wantValues: {}, avoidValues: {} },
      round10: false,
      over100: false,
    })

  it('emits rarity before tier', () => {
    const out = build({ rarity: { normal: false, magic: true, rare: true }, tier: { min: 5, max: 16 } })
    expect(out.startsWith('"y: (m|r)" ')).toBe(true)
  })

  it('revives 0..6 is inert', () => {
    const out = build({ revives: { min: 0, max: 6 } })
    expect(out).not.toContain('le:')
  })

  it('revives min 2 max 6 emits "le: [2-6]"', () => {
    const out = build({ revives: { min: 2, max: 6 } })
    expect(out).toBe('"le: [2-6]"')
  })

  it('revives exactly 3..3 emits "le: 3"', () => {
    const out = build({ revives: { min: 3, max: 3 } })
    expect(out).toBe('"le: 3"')
  })

  it('revives 2..3 emits "le: [23]"', () => {
    const out = build({ revives: { min: 2, max: 3 } })
    expect(out).toBe('"le: [23]"')
  })
})

describe('waystone-engine: tier token (poe2.re July 2026 "er " fix)', () => {
  it('tier 12-15 emits "er 1[2345]\\)" (over-10 only)', () => {
    expect(ours({ tierMin: 12, tierMax: 15 })).toBe('"er 1[2345]\\)"')
  })

  it('tier 8-9 emits "er [89]\\)" (under-10 only)', () => {
    expect(ours({ tierMin: 8, tierMax: 9 })).toBe('"er [89]\\)"')
  })

  it('tier 16-16 emits "er 16\\)" (single over-10 value)', () => {
    expect(ours({ tierMin: 16, tierMax: 16 })).toBe('"er 16\\)"')
  })

  it('tier 5-10 emits "er [5-9]\\)|er 10\\)" (each branch prefixed)', () => {
    expect(ours({ tierMin: 5, tierMax: 10 })).toBe('"er [5-9]\\)|er 10\\)"')
  })

  it('tier 2-16 emits "er [2-9]\\)|er 1[0123456]\\)" (each branch prefixed)', () => {
    expect(ours({ tierMin: 2, tierMax: 16 })).toBe('"er [2-9]\\)|er 1[0123456]\\)"')
  })

  // Behavioral: the "er " prefix pins the token to the "...er N)" tail of a waystone
  // name line so it can't false-match other parenthesized numbers (the upstream bug).
  it('tier 8-9 token matches waystone tier names, magic or not, no anchor', () => {
    const inner = ours({ tierMin: 8, tierMax: 9 }).slice(1, -1)
    const re = new RegExp(inner, 'i')
    expect(re.test('Waystone (Tier 9)')).toBe(true)
    expect(re.test('Waystone (Tier 8) of Rain')).toBe(true)
  })

  it('tier 12-15 token matches "Waystone (Tier 13)"', () => {
    const inner = ours({ tierMin: 12, tierMax: 15 }).slice(1, -1)
    const re = new RegExp(inner, 'i')
    expect(re.test('Waystone (Tier 13)')).toBe(true)
  })

  it('tier 12-15 token does NOT match "Uncut Skill Gem (Level 13)" (the false-positive class the upstream fix targets)', () => {
    const inner = ours({ tierMin: 12, tierMax: 15 }).slice(1, -1)
    const re = new RegExp(inner, 'i')
    expect(re.test('Uncut Skill Gem (Level 13)')).toBe(false)
  })
})

describe('waystone-engine: parity with poe2.re reference implementation', () => {
  for (const c of CASES) {
    it(c.label, () => {
      expect(ours(c.args)).toBe(theirs(c.args))
    })
  }

  it('user-reported case: tier 2-16 + two prefixes matches poe2.re exactly', () => {
    const args = { tierMin: 2, tierMax: 16, prefixIds: [FIRE, ENFEEBLE] }
    // The tier slice is deterministic; the mod tokens come from the selected prefixes in
    // WAYSTONE_MODS order, joined for "any" mode. Derived from the data so the pin
    // survives a waystone data refresh.
    const tokens = WAYSTONE_MODS.filter((m) => m.id === FIRE || m.id === ENFEEBLE)
      .map((m) => m.regex)
      .join('|')
    const expected = `"er [2-9]\\)|er 1[0123456]\\)" "${tokens}"`
    expect(theirs(args)).toBe(expected)
    expect(ours(args)).toBe(expected)
  })
})

describe('Waystone critical hit chance minimum', () => {
  it.each(['en', 'tr'] as const)('matches the chance on its own line in %s', (lang) => {
    const id = 355009668
    const mod = getWaystoneMods(lang).find((m) => m.id === id)!
    const [chance, bonus] = mod.text.split('|')
    const want = ours({ prefixIds: [id], wantValues: { [id]: 260 } }, lang)
    const avoid = ours({ suffixIds: [id], avoidValues: { [id]: 260 } }, lang)
    expect(avoid).toBe(`"!${want.slice(1)}`)
    const matcher = new RegExp(want.slice(1, -1), 'i')
    const line = (n: number) => chance.replace('#', `${n}(260-300)`)
    expect(matcher.test(line(259))).toBe(false)
    expect(matcher.test(line(260))).toBe(true)
    expect(matcher.test(line(300))).toBe(true)
    expect(matcher.test(bonus.replace('#', '30(11-30)'))).toBe(false)
    expect(ours({ prefixIds: [id] }, lang)).toBe(`"${mod.regex}"`)
  })
})
