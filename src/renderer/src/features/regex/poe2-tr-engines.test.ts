import { describe, expect, it } from 'vitest'
import { generateRarityRegex } from './rarity-regex'
import { buildWaystoneRegex } from './waystone-engine'
import { buildTabletRegex, type TabletBuildArgs } from './tablet-engine'
import { buildRelicRegex } from './relic-engine'
import { buildVendorRegex, buildVendorGroupsRegex } from './vendor-engine'
import { DEFAULT_VENDOR_SETTINGS, type VendorSettings } from '@shared/data/regex/vendor-toggles'
import { getWaystoneMods } from '@shared/data/regex/waystone-mods'
import { getTabletMods } from '@shared/data/regex/tablet-mods'
import { getRelicMods } from '@shared/data/regex/relic-mods'
import { normalizeTurkishSearch, matchesLocalizedSearch } from '@shared/data/regex/regex-language'

function emptyWaystoneArgs(mods = getWaystoneMods('tr')): Parameters<typeof buildWaystoneRegex>[0] {
  return {
    mods,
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
    selections: { want: new Set<number>(), avoid: new Set<number>(), wantMode: 'any', wantValues: {}, avoidValues: {} },
    round10: false,
    over100: false,
    customText: '',
  }
}

function emptyTabletArgs(mods = getTabletMods('tr')): TabletBuildArgs {
  return {
    mods,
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
    uses: { enabled: false, value: 1 },
    selections: { want: new Set<number>(), wantMode: 'any', wantValues: {} },
    round10: false,
    customText: '',
  }
}

function stripQuotes(s: string): string {
  return s.replace(/^"|"$/g, '')
}

describe('PoE2 Turkish regex engines & search', () => {
  it('generateRarityRegex emits collision-free Turkish rarity tokens', () => {
    expect(generateRarityRegex({ normal: false, magic: false, rare: false }, 'tr')).toBeNull()
    expect(generateRarityRegex({ normal: true, magic: true, rare: true }, 'tr')).toBeNull()

    expect(generateRarityRegex({ normal: true, magic: false, rare: false }, 'tr')).toBe('"k: no"')
    expect(generateRarityRegex({ normal: false, magic: true, rare: false }, 'tr')).toBe('"k: b"')
    expect(generateRarityRegex({ normal: false, magic: false, rare: true }, 'tr')).toBe('"k: na"')
    expect(generateRarityRegex({ normal: true, magic: true, rare: false }, 'tr')).toBe('"k: (no|b)"')
    expect(generateRarityRegex({ normal: false, magic: true, rare: true }, 'tr')).toBe('"k: (b|na)"')

    const rareRe = new RegExp(stripQuotes(generateRarityRegex({ normal: false, magic: false, rare: true }, 'tr')!), 'i')
    expect(rareRe.test('Nadirlik: Nadir')).toBe(true)
    expect(rareRe.test('Nadirlik: Normal')).toBe(false)
    expect(rareRe.test('Nadirlik: Büyülü')).toBe(false)
  })

  it('buildWaystoneRegex generates valid Turkish Waystone regexes matching real tooltips', () => {
    const trMods = getWaystoneMods('tr')
    const chilled = trMods.find((m) => m.id === 525934570)!
    const crit = trMods.find((m) => m.id === 355009668)!

    const args = emptyWaystoneArgs(trMods)
    args.tier = { min: 15, max: 16 }
    args.corruption = { corrupted: false, uncorrupted: true }
    args.rarity = { normal: false, magic: false, rare: true }
    args.qualifiers = { delirious: true, anyPack: true }
    args.selections.avoid = new Set([chilled.id])
    args.selections.want = new Set([crit.id])
    args.lang = 'tr'

    const out = buildWaystoneRegex(args)
    expect(out).toContain('"me 1[56]\\)"')
    expect(out).toContain('!bozul')
    expect(out).toContain('"k: na"')
    expect(out).toContain('"(delir|hezeyan)')
    expect(out).toContain(chilled.regex)
    expect(out).toContain(crit.regex)

    const tooltip = [
      'Nadirlik: Nadir',
      'Yoltaşı (Kademe 15)',
      'Canavarlar %45 artırılmış kritik vuruş şansına sahiptir',
      'Canavarlar %+30 Kritik Hasar Bonusuna sahiptir',
    ].join('\n')

    expect(new RegExp('me 1[56]\\)', 'i').test(tooltip)).toBe(true)
    expect(new RegExp(chilled.regex, 'i').test(tooltip)).toBe(false)
    expect(new RegExp(crit.regex, 'i').test(tooltip)).toBe(true)
  })

  it('buildTabletRegex generates Turkish tablet types, rarity, and translated mods', () => {
    const trMods = getTabletMods('tr')
    const uniqueRareMod = trMods.find((m) => m.id === 352380491)!
    const args = emptyTabletArgs(trMods)
    args.rarity.magic = true
    args.type.breach = true
    args.type.expedition = true
    args.uses = { enabled: true, value: 8 }
    args.selections.want = new Set([uniqueRareMod.id])
    args.lang = 'tr'

    const out = buildTabletRegex(args)
    expect(out).toContain('"k: b"')
    expect(out).toContain('"(yar|şif)"')
    expect(out).toContain(' (us|kul)')
    expect(out).toContain(`"${uniqueRareMod.regex}"`)

    expect(new RegExp('(yar|şif)', 'i').test('Yarık Tableti')).toBe(true)
    expect(new RegExp('(yar|şif)', 'i').test('Keşif Tableti')).toBe(true)
    expect(new RegExp('(yar|şif)', 'i').test('Ritüel Tableti')).toBe(false)
  })

  it('buildRelicRegex handles getRelicMods("tr") without breaking token output', () => {
    const relicMods = getRelicMods('tr')
    const move = relicMods.find((m) => m.id === 462259949)!
    const avoid = relicMods.find((m) => m.id === 538361169)!

    const out = buildRelicRegex({
      mods: relicMods,
      selections: { want: new Set([move.id, avoid.id]), wantValues: {}, matchType: 'any' },
    })
    expect(out).toBe(`"${move.regex}|${avoid.regex}"`)
  })

  it('buildVendorRegex and buildVendorGroupsRegex emit Turkish gear filters', () => {
    const g1: VendorSettings = structuredClone(DEFAULT_VENDOR_SETTINGS)
    g1.itemProperty.quality = true
    g1.itemType.rare = true
    g1.characterLevel = { min: 40, max: 42 }
    g1.resistances.fire = true
    g1.resistances.cold = true
    g1.movementSpeed.move30 = true
    g1.itemMods.spellDamage = true
    g1.itemClass.boots = true

    const r1 = buildVendorRegex(g1, 'tr')
    expect(r1).toContain('(y|e): \\+')
    expect(r1).toContain('k: na')
    expect(r1).toContain('ği: seviye ')
    expect(r1).toContain('(teş|ğuk) d')
    expect(r1).toContain('%30 hareket h')
    expect(r1).toContain('büyü hasar')
    expect(r1).toContain('(s|fı): aya')

    const g2: VendorSettings = structuredClone(DEFAULT_VENDOR_SETTINGS)
    g2.movementSpeed = { move30: true, move25: true, move20: true, move15: true, move10: true }
    const g3: VendorSettings = structuredClone(DEFAULT_VENDOR_SETTINGS)
    g3.movementSpeed = { move30: true, move25: true, move20: false, move15: false, move10: false }
    const grouped = buildVendorGroupsRegex([g1, g2], 'tr')
    expect(grouped).toContain(r1)
    expect(grouped).toContain('"%\\d+ hareket h"')

    const multiMove = stripQuotes(buildVendorRegex(g3, 'tr'))
    expect(new RegExp(multiMove, 'i').test('%30 hareket hızı artışı')).toBe(true)
    expect(new RegExp(multiMove, 'i').test('%25 hareket hızı artışı')).toBe(true)
    expect(new RegExp(multiMove, 'i').test('%10 hareket hızı artışı')).toBe(false)
  })

  it('normalizeTurkishSearch & matchesLocalizedSearch handle İ/i, I/ı, diacritics, and EN fallback', () => {
    expect(normalizeTurkishSearch('Işın Almış Tablet')).toBe('isin almis tablet')
    expect(normalizeTurkishSearch('İsabet Oranı')).toBe('isabet orani')

    // ASCII-folded query matches Turkish text
    expect(matchesLocalizedSearch('yoltasi', 'Yoltaşı (Kademe 15)')).toBe(true)
    expect(matchesLocalizedSearch('buyulu nadirlik', 'Nadirlik: Büyülü')).toBe(true)
    expect(matchesLocalizedSearch('sogumus zemin', 'Alanda yer yer Soğumuş Zemin bulunur')).toBe(true)
    expect(matchesLocalizedSearch('ates direnci', 'Ateş Direncine +%35')).toBe(true)

    // Case-insensitive dotted İ vs i and dotless ı vs I
    expect(matchesLocalizedSearch('isik', 'IŞIK ALMIŞ')).toBe(true)
    expect(matchesLocalizedSearch('ISIN', 'Işın Almış Tablet')).toBe(true)

    // Dual-language search across primary text and glossary searchText
    expect(
      matchesLocalizedSearch(
        'shocked',
        'Alanda yer yer Şoklanmış Zemin bulunur',
        'şoklanmış zemin shocked ground yıldırım',
      ),
    ).toBe(true)
    expect(matchesLocalizedSearch('nonexistent mod', 'Ateş Direncine +%35', 'ates direnci')).toBe(false)
  })
})
