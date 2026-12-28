import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Fixes, type ItemRef, MAX_UNKNOWN, resolveItemMods } from './resolve'
import type { ModPools } from './types'

const IDS = [
  'cobalt',
  'cobaltUnique',
  'ruby',
  'emerald',
  'boots',
  'gloves',
  'watcher',
  'spectrumRuby',
  'spectrumEmerald',
  'odd',
  'mystery',
]

const REAL_FILE = new URL('../../data/mod-pools-poe1.json', import.meta.url)

/** The set of these ids, delta-encoded as pack.mjs writes it. */
const set = (...ids: string[]) =>
  ids
    .map((id) => IDS.indexOf(id))
    .sort((a, b) => a - b)
    .map((at, i, all) => at - (all[i - 1] ?? 0))

const SETS = [
  set(),
  set('cobalt'),
  set('cobaltUnique'),
  set('ruby'),
  set('emerald'),
  set('boots'),
  set('gloves'),
  set('watcher'),
  set('ruby', 'spectrumRuby'),
  set('emerald', 'spectrumEmerald'),
  set('odd'),
]

const pools = (over: Partial<ModPools> = {}): ModPools => ({
  schemaVersion: 1,
  ids: IDS,
  unexplained: [IDS.indexOf('mystery')],
  sets: SETS,
  bases: {
    'Cobalt Jewel': ['jewel.base', 1, 2],
    'Crimson Jewel': ['jewel.base', 3, 0],
    'Viridian Jewel': ['jewel.base', 4, 0],
    'Iron Greaves': ['armour.boots', 5, 0],
    'Iron Gauntlets': ['armour.gloves', 6, 0],
    'Odd Thing': [null, 10, 0],
  },
  uniques: {
    "Watcher's Eye": { 'Cobalt Jewel': 7 },
    'Grand Spectrum': { 'Crimson Jewel': 8, 'Viridian Jewel': 9 },
    'Odd Relic': { 'Odd Thing': 10 },
  },
  categories: {
    'jewel.base': { label: 'Base Jewel', leaves: ['jewel.base'] },
    armour: { label: 'Armour', leaves: ['armour.boots', 'armour.gloves'] },
    'armour.boots': { label: 'Boots', leaves: ['armour.boots'] },
    'monster.beast': { label: 'Beast', leaves: ['monster.beast'] },
  },
  unmatched: 0,
  ...over,
})

const item = (over: Partial<ItemRef>): ItemRef => ({ name: null, type: null, category: null, rarity: null, ...over })

/** What stays visible, the unexplained stat aside. */
function shown(over: Partial<ItemRef>, data = pools(), fixes?: Fixes): string[] {
  const reply = resolveItemMods(data, item(over), fixes)
  if (reply.status !== 'filtered') throw new Error(reply.status)
  return IDS.filter((id) => id !== 'mystery' && !reply.hide.includes(id))
}

describe('resolveItemMods', () => {
  it.each([
    [{ type: 'Cobalt Jewel', rarity: null }, ['cobalt', 'cobaltUnique']],
    [{ type: 'Cobalt Jewel', rarity: 'anything' }, ['cobalt', 'cobaltUnique']],
    [{ type: 'Cobalt Jewel', rarity: 'normal' }, ['cobalt']],
    [{ type: 'Cobalt Jewel', rarity: 'magic' }, ['cobalt']],
    [{ type: 'Cobalt Jewel', rarity: 'rare' }, ['cobalt']],
    [{ type: 'Cobalt Jewel', rarity: 'nonunique' }, ['cobalt']],
    [{ type: 'Cobalt Jewel', rarity: 'unique' }, ['cobaltUnique']],
    [{ type: 'Cobalt Jewel', rarity: 'uniquefoil' }, ['cobaltUnique']],
  ])('picks the sets of a base by rarity: %o', (ref, ids) => {
    expect(shown(ref)).toEqual(ids)
  })

  it('name beats type beats category', () => {
    const ref = { name: "Watcher's Eye", type: 'Iron Greaves', category: 'armour.boots', rarity: 'rare' }
    expect(shown(ref)).toEqual(['watcher'])
    expect(resolveItemMods(pools(), item(ref))).toMatchObject({ label: "Watcher's Eye" })
    expect(shown({ type: 'Cobalt Jewel', category: 'armour.boots', rarity: 'rare' })).toEqual(['cobalt'])
    expect(resolveItemMods(pools(), item({ category: 'armour.boots' }))).toMatchObject({ label: 'Boots' })
  })

  it('uses the picked base of a unique with several bases', () => {
    expect(shown({ name: 'Grand Spectrum', type: 'Crimson Jewel' })).toEqual(['ruby', 'spectrumRuby'])
    expect(shown({ name: 'Grand Spectrum' })).toEqual(['ruby', 'emerald', 'spectrumRuby', 'spectrumEmerald'])
    expect(shown({ name: 'Grand Spectrum', type: 'Iron Greaves' })).toEqual(shown({ name: 'Grand Spectrum' }))
  })

  it('joins every base of a category, and of a parent category', () => {
    expect(shown({ category: 'jewel.base', rarity: 'rare' })).toEqual(['cobalt', 'ruby', 'emerald'])
    expect(shown({ category: 'jewel.base', rarity: 'unique' })).toEqual(['cobaltUnique'])
    expect(shown({ category: 'armour' })).toEqual(['boots', 'gloves'])
    expect(resolveItemMods(pools(), item({ category: 'armour' }))).toMatchObject({ label: 'Armour' })
  })

  it('never hides an unexplained stat, nor an id the file does not know', () => {
    const reply = resolveItemMods(pools(), item({ type: 'Iron Greaves' }))
    expect(reply).toEqual({
      status: 'filtered',
      label: 'Iron Greaves',
      hide: IDS.filter((id) => id !== 'boots' && id !== 'mystery'),
      keep: ['boots', 'mystery'],
      spare: MAX_UNKNOWN,
    })
  })

  it('names every stat of the file, to hide or to keep', () => {
    const reply = resolveItemMods(pools(), item({ category: 'jewel.base' }))
    if (reply.status !== 'filtered') throw new Error(reply.status)
    expect([...reply.hide, ...reply.keep].sort()).toEqual([...IDS].sort())
  })

  it('leaves the page the unknown stats that the data has not used up', () => {
    const at = (unmatched: number) => resolveItemMods(pools({ unmatched }), item({ type: 'Iron Greaves' }))
    expect(MAX_UNKNOWN).toBe(300)
    expect(at(100)).toMatchObject({ status: 'filtered', spare: 200 })
    expect(at(300)).toMatchObject({ status: 'filtered', spare: 0 })
    expect(at(301)).toEqual({ status: 'behind' })
  })

  it('answers behind only where it would have filtered', () => {
    const data = pools({ unmatched: 301 })
    for (const ref of [{ category: 'armour' }, { name: 'Grand Spectrum' }])
      expect(resolveItemMods(data, item(ref))).toEqual({ status: 'behind' })
    expect(resolveItemMods(data, item({ type: 'Odd Thing' })).status).toBe('no-data')
    expect(resolveItemMods(data, item({ type: 'New Base' })).status).toBe('unavailable')
    expect(resolveItemMods(data, item({})).status).toBe('no-item')
  })

  it('filters every category, with no list of ready ones', () => {
    for (const ref of [{ category: 'armour' }, { type: 'Iron Gauntlets' }, { name: 'Grand Spectrum' }])
      expect(resolveItemMods(pools(), item(ref)).status).toBe('filtered')
  })

  it('answers no-data for a base or unique without a category', () => {
    expect(resolveItemMods(pools(), item({ type: 'Odd Thing' }))).toEqual({ status: 'no-data', label: 'Odd Thing' })
    expect(resolveItemMods(pools(), item({ name: 'Odd Relic' }))).toEqual({ status: 'no-data', label: 'Odd Relic' })
  })

  it('answers no-data when nothing in the data is on the item', () => {
    const bare = pools({
      bases: { 'Iron Greaves': ['armour.boots', 0, 0], 'Iron Gauntlets': ['armour.gloves', 0, 0] },
    })
    for (const [ref, label] of [
      [{ type: 'Iron Greaves' }, 'Iron Greaves'],
      [{ category: 'armour' }, 'Armour'],
    ] as const)
      expect(resolveItemMods(bare, item(ref))).toEqual({ status: 'no-data', label })
  })

  it('answers no-data for an unknown unique, unavailable for an unknown base or category', () => {
    expect(resolveItemMods(pools(), item({ name: 'New Unique', type: 'Cobalt Jewel' }))).toEqual({
      status: 'no-data',
      label: 'New Unique',
    })
    for (const ref of [{ type: 'New Base', category: 'armour' }, { category: 'new.category' }])
      expect(resolveItemMods(pools(), item(ref))).toEqual({ status: 'unavailable' })
  })

  it('answers unavailable for a category that no base is in, rather than hiding everything', () => {
    expect(resolveItemMods(pools(), item({ category: 'monster.beast' }))).toEqual({
      status: 'unavailable',
    })
  })

  it('answers no-item without a name, a type and a category', () => {
    expect(resolveItemMods(pools(), item({ rarity: 'rare' }))).toEqual({ status: 'no-item' })
    expect(resolveItemMods(pools(), item({ name: '', type: '', category: '' }))).toEqual({ status: 'no-item' })
  })

  it.each(['__proto__', 'constructor', 'toString'])('treats "%s" as an unknown name', (key) => {
    expect(resolveItemMods(pools(), item({ name: key }))).toEqual({ status: 'no-data', label: key })
    expect(resolveItemMods(pools(), item({ type: key }))).toEqual({ status: 'unavailable' })
    expect(resolveItemMods(pools(), item({ category: key }))).toEqual({ status: 'unavailable' })
    expect(shown({ name: 'Grand Spectrum', type: key })).toEqual(shown({ name: 'Grand Spectrum' }))
  })

  // Only `npm run build-mod-pools` writes the file, so CI has none
  it.skipIf(!existsSync(REAL_FILE))('hides flat maximum Life for a Cobalt Jewel in the real PoE1 file', () => {
    const real: ModPools = JSON.parse(readFileSync(REAL_FILE, 'utf8'))
    const reply = resolveItemMods(real, item({ type: 'Cobalt Jewel' }))
    expect(real.ids).toContain('explicit.stat_3299347043')
    expect(reply.status === 'filtered' && reply.hide).toContain('explicit.stat_3299347043')
  })
})

describe('resolveItemMods with corrections', () => {
  const withFixes = (over: Partial<ItemRef>, fixes: Fixes) => shown(over, pools(), fixes)
  const five = ['cobalt', 'cobaltUnique', 'ruby', 'emerald', 'watcher']

  it('shows the corrections of a unique on that unique only', () => {
    const fixes = {
      "unique:Watcher's Eye": ['boots'],
      'unique:Grand Spectrum': ['gloves'],
      'base:Cobalt Jewel': ['odd'],
    }
    expect(withFixes({ name: "Watcher's Eye", type: 'Cobalt Jewel' }, fixes)).toEqual(['boots', 'watcher'])
  })

  it('names a corrected stat to keep, not to hide', () => {
    const reply = resolveItemMods(pools(), item({ type: 'Iron Greaves' }), { 'base:Iron Greaves': ['ruby'] })
    if (reply.status !== 'filtered') throw new Error(reply.status)
    expect(reply.keep).toEqual(['ruby', 'boots', 'mystery'])
    expect(reply.hide).toEqual(IDS.filter((id) => !reply.keep.includes(id)))
  })

  it.each([
    [null, ['cobalt', 'cobaltUnique', 'ruby', 'emerald', 'boots']],
    ['rare', ['cobalt', 'ruby']],
    ['nonunique', ['cobalt', 'ruby']],
    ['unique', ['cobaltUnique', 'emerald', 'boots']],
  ])('picks the corrections of a base by rarity: %s', (rarity, ids) => {
    const fixes = {
      'base:Cobalt Jewel': ['ruby'],
      'uniques:Cobalt Jewel': ['emerald'],
      "unique:Watcher's Eye": ['boots'],
      'unique:Grand Spectrum': ['gloves'],
      'category:jewel.base': ['odd'],
    }
    expect(withFixes({ type: 'Cobalt Jewel', rarity }, fixes)).toEqual(ids)
  })

  it('shows on a category what was corrected on it, its leaves and the bases and uniques in it', () => {
    const fixes = {
      'category:armour': ['cobalt'],
      'category:armour.boots': ['ruby'],
      'category:jewel.base': ['odd'],
      'base:Iron Gauntlets': ['emerald'],
      'uniques:Iron Greaves': ['watcher'],
      "unique:Watcher's Eye": ['cobaltUnique'],
    }
    expect(withFixes({ category: 'armour' }, fixes)).toEqual([
      'cobalt',
      'ruby',
      'emerald',
      'boots',
      'gloves',
      'watcher',
    ])
    expect(withFixes({ category: 'armour', rarity: 'nonunique' }, fixes)).not.toContain('watcher')
    // Learned while the parent was searched, so it says nothing about boots.
    expect(withFixes({ category: 'armour.boots' }, fixes)).toEqual(['ruby', 'boots', 'watcher'])
    expect(withFixes({ category: 'jewel.base', rarity: 'unique' }, fixes)).toEqual(['cobaltUnique', 'odd'])
  })

  it('gives up on one base or unique at 5 corrections', () => {
    const at = (over: Partial<ItemRef>, fixes: Fixes) => resolveItemMods(pools(), item(over), fixes)
    const greaves = { type: 'Iron Greaves' }
    expect(at(greaves, { 'base:Iron Greaves': five.slice(1) }).status).toBe('filtered')
    expect(at(greaves, { 'base:Iron Greaves': five })).toEqual({ status: 'no-data', label: 'Iron Greaves' })
    const eye = { name: "Watcher's Eye" }
    const others = ['cobalt', 'ruby', 'emerald', 'boots', 'gloves']
    expect(at(eye, { "unique:Watcher's Eye": others.slice(1) }).status).toBe('filtered')
    expect(at(eye, { "unique:Watcher's Eye": others })).toEqual({ status: 'no-data', label: "Watcher's Eye" })
  })

  it('counts those of a base and of its unknown uniques together, each stat once', () => {
    const at = (fixes: Fixes, rarity: string | null = null) =>
      resolveItemMods(pools(), item({ type: 'Iron Greaves', rarity }), fixes).status
    const split = { 'base:Iron Greaves': five.slice(0, 2), 'uniques:Iron Greaves': five.slice(2) }
    expect(at(split)).toBe('no-data')
    expect(at(split, 'rare')).toBe('filtered')
    expect(at({ 'base:Iron Greaves': five.slice(1), 'uniques:Iron Greaves': five.slice(1) })).toBe('filtered')
  })

  it('does not count what its known uniques or its category were corrected by', () => {
    const others = ['ruby', 'emerald', 'boots', 'gloves', 'odd']
    const fixes = { "unique:Watcher's Eye": others, 'category:jewel.base': others }
    expect(withFixes({ type: 'Cobalt Jewel' }, fixes)).toEqual(['cobalt', 'cobaltUnique', ...others])
  })

  it('keeps a category filtered, however many corrections it has', () => {
    const fixes = { 'base:Iron Greaves': five, 'category:armour': ['odd', 'gloves'] }
    expect(withFixes({ category: 'armour' }, fixes)).toEqual(
      IDS.filter((id) => [...five, 'boots', 'gloves', 'odd'].includes(id)),
    )
  })

  it('takes no notice of what the file shows by now, or no longer has', () => {
    const newer = pools({ sets: SETS.map((s, i) => (i === 5 ? set(...five, 'boots') : s)) })
    const reply = resolveItemMods(newer, item({ type: 'Iron Greaves' }), { 'base:Iron Greaves': [...five, 'gone'] })
    expect(reply).toEqual(resolveItemMods(newer, item({ type: 'Iron Greaves' })))
    expect(reply.status).toBe('filtered')
  })

  it('gives up on an item also while the data is behind', () => {
    const behind = pools({ unmatched: 301 })
    const at = (over: Partial<ItemRef>) => resolveItemMods(behind, item(over), { 'base:Iron Greaves': five }).status
    expect(at({ type: 'Iron Greaves' })).toBe('no-data')
    expect(at({ category: 'armour' })).toBe('behind')
  })

  describe('of a stat with options', () => {
    const options = Array.from({ length: 472 }, (_, i) => `allocates|${i}`)
    const data = pools({ ids: [...IDS, ...options], sets: [...SETS, [0, IDS.length]] })
    /** Here the Cobalt Jewel has the first option. */
    const one: ModPools = { ...data, bases: { ...data.bases, 'Cobalt Jewel': ['jewel.base', SETS.length, 0] } }
    const keep = (from: ModPools, over: Partial<ItemRef>, fixes: Fixes) => {
      const reply = resolveItemMods(from, item(over), fixes)
      if (reply.status !== 'filtered') throw new Error(reply.status)
      return reply.keep
    }

    it('shows them all, and counts them once', () => {
      const four = ['allocates', ...five.slice(0, 3)]
      expect(keep(data, { type: 'Iron Greaves' }, { 'base:Iron Greaves': four })).toEqual(
        expect.arrayContaining(options),
      )
      expect(
        resolveItemMods(data, item({ type: 'Iron Greaves' }), { 'base:Iron Greaves': [...four, 'watcher'] }).status,
      ).toBe('no-data')
    })

    it('takes no notice of it once the file shows one of them for the item', () => {
      expect(keep(one, { type: 'Cobalt Jewel' }, { 'base:Cobalt Jewel': ['allocates'] })).toEqual([
        'cobalt',
        'mystery',
        'allocates|0',
      ])
    })

    it('shows them all on a category, although the file has one of them on another base', () => {
      expect(keep(one, { category: 'jewel.base' }, { 'base:Crimson Jewel': ['allocates'] })).toEqual(
        expect.arrayContaining(options),
      )
    })
  })

  it.each(['constructor', '__proto__'])('is not harmed by corrections of "%s"', (name) => {
    const fixes = { [`base:${name}`]: five, [`unique:${name}`]: five, [`category:${name}`]: five, [name]: five }
    for (const over of [{ type: 'Cobalt Jewel' }, { category: 'armour' }, { name: 'Grand Spectrum' }])
      expect(withFixes(over, fixes)).toEqual(shown(over))
    expect(resolveItemMods(pools(), item({ type: name }), fixes)).toEqual({ status: 'unavailable' })
    expect(withFixes({ type: 'Cobalt Jewel' }, { 'base:Cobalt Jewel': [name] })).toEqual(
      shown({ type: 'Cobalt Jewel' }),
    )
  })
})
