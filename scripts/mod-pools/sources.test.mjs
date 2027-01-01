import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertNotEmpty,
  auraUniques,
  createBaseResolver,
  fetchSources,
  generatedUniques,
  loadCategories,
  loadSiteStats,
} from './sources.mjs'
import { createStatIndex } from './stats.mjs'

const resolve = createBaseResolver(['Sundering Axe', 'Ezomyte Axe', 'Two-Toned Boots', 'Maelström Staff'])
const unique = (base, ...lines) => ({ name: 'U', base, lines })

describe('createBaseResolver', () => {
  it('collects every base of a block, once each and in order', () => {
    expect(resolve(unique('Sundering Axe', 'Ezomyte Axe', 'SomeMod1', 'Sundering Axe'))).toEqual({
      name: 'U',
      bases: ['Sundering Axe', 'Ezomyte Axe'],
      lines: ['SomeMod1'],
    })
  })

  it('keeps which lines are implicits', () => {
    expect(resolve({ ...unique('Ezomyte Axe', 'SomeMod1', 'SomeMod2'), implicits: ['SomeMod1'] }).implicits).toEqual([
      'SomeMod1',
    ])
  })

  it('ignores the defence suffix of a base name', () => {
    expect(resolve(unique('Two-Toned Boots (Armour/Evasion)', 'Two-Toned Boots (Armour/Energy Shield)'))).toEqual({
      name: 'U',
      bases: ['Two-Toned Boots'],
      lines: [],
    })
  })

  it('matches accents and gives the base_items spelling', () => {
    expect(resolve(unique('Maelstrom Staff')).bases).toEqual(['Maelström Staff'])
  })

  it('finds the base behind a flag line', () => {
    expect(resolve(unique('Shaper Item', 'Ezomyte Axe', 'SomeMod1'))).toEqual({
      name: 'U',
      bases: ['Ezomyte Axe'],
      lines: ['SomeMod1'],
    })
  })

  it('drops flag lines but keeps lines that are mod texts', () => {
    const lines = ['Corrupted', 'Historic', 'Elder Item', 'Mirrored', 'Projectiles Fork']
    expect(resolve(unique('Ezomyte Axe', ...lines)).lines).toEqual(['Historic', 'Projectiles Fork'])
  })

  it('returns no bases when none is known', () => {
    expect(resolve(unique('Missing Staff', 'SomeMod1'))).toEqual({
      name: 'U',
      bases: [],
      lines: ['Missing Staff', 'SomeMod1'],
    })
  })
})

describe('auraUniques', () => {
  it("splits the mods of one file between Watcher's Eye and Sublime Vision", () => {
    const [eye, vision] = auraUniques(['AngerFireDamage', 'SublimeVisionAnger', 'SummonArbalistsCold'])
    expect(eye).toEqual({
      name: "Watcher's Eye",
      bases: ['Prismatic Jewel'],
      lines: [
        '(4-6)% increased maximum Energy Shield',
        '(4-6)% increased maximum Life',
        '(4-6)% increased maximum Mana',
        'AngerFireDamage',
      ],
    })
    expect(vision).toEqual({ name: 'Sublime Vision', bases: ['Prismatic Jewel'], lines: ['SublimeVisionAnger'] })
  })

  it('leaves out one without mods, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const names = (modIds) => auraUniques(modIds).map(({ name }) => name)
    expect(names(['AngerFireDamage'])).toEqual(["Watcher's Eye"])
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^WARNING: poe1: .*Sublime Vision/))
    warn.mockClear()
    expect(names(['SublimeVisionAnger'])).toEqual(['Sublime Vision'])
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^WARNING: poe1: .*Watcher's Eye/))
    warn.mockClear()
    expect(names([])).toEqual([])
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

describe('generatedUniques', () => {
  it('gives the uniques Path of Building writes in code the shape of the others', () => {
    expect(generatedUniques('poe1')).toContainEqual({ name: 'Forbidden Flame', bases: ['Crimson Jewel'], lines: [] })
    expect(generatedUniques('poe2')).toHaveLength(8)
  })
})

const SITE = {
  poe1: 'https://www.pathofexile.com/api/trade/data/stats',
  poe2: 'https://www.pathofexile.com/api/trade2/data/stats',
}

/** Stands in for the downloader. An Error as a body is a request that fails. */
const createGet = (bodies) =>
  vi.fn(async (url) => {
    const body = bodies[url] ?? new Error(`Not expected: ${url}`)
    if (body instanceof Error) throw body
    return body
  })
const askedOf = (get) => get.mock.calls.map(([url]) => url)

describe('loadSiteStats', () => {
  const copyOf = (game) =>
    `https://raw.githubusercontent.com/Sidekick-Poe/Sidekick/main/data/${game}/en/trade-stats.json`
  const answer = (...entries) => JSON.stringify({ result: [{ id: 'explicit', label: 'Explicit', entries }] })
  const life = { id: 'explicit.stat_1', text: '# to maximum Life' }
  const tier = (id, name) => ({ id: `pseudo.tier#${id}`, text: `Tier (${name})`, optionText: name })
  const copy = JSON.stringify([life, tier(1, 'Lesser'), tier(2, 'Greater')])

  const idsIn = (siteStats) => createStatIndex({ mods: {}, translations: [], modHashes: new Map(), siteStats }).ids

  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it.each(Object.entries(SITE))('takes the list of %s from the site, with one request', async (game, url) => {
    const get = createGet({ [url]: answer({ ...life, type: 'explicit' }) })
    expect(await loadSiteStats(game, get)).toEqual([life])
    expect(askedOf(get)).toEqual([url])
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('reads the stats of every group', async () => {
    const groups = [{ entries: [life] }, { entries: [{ id: 'rune.stat_1', text: life.text }] }]
    const get = createGet({ [SITE.poe2]: JSON.stringify({ result: groups }) })
    expect(idsIn(await loadSiteStats('poe2', get))).toEqual(['explicit.stat_1', 'rune.stat_1'])
  })

  it('leads to the same id for a stat with options as the copy, which has one entry per option', async () => {
    const options = [
      { id: 1, text: 'Lesser' },
      { id: 2, text: 'Greater' },
    ]
    const live = answer(life, { id: 'pseudo.tier', text: 'Tier (#)', type: 'pseudo', option: { options } })
    const ofSite = await loadSiteStats('poe1', createGet({ [SITE.poe1]: live }))
    const other = { id: 'explicit.stat_9', text: 'Other' }
    const ofCopy = await loadSiteStats('poe1', createGet({ [copyOf('poe1')]: copy }), [other])
    expect(idsIn(ofSite)).toEqual(['explicit.stat_1', 'pseudo.tier'])
    expect(idsIn(ofCopy)).toEqual([other.id, ...idsIn(ofSite)])
  })

  const useless = [
    ['an error', new Error('HTTP 403')],
    ['a page', '<!DOCTYPE html><title>Just a moment...</title>'],
    ['an empty list', JSON.stringify({ result: [] })],
    ['only empty groups', answer()],
    ['a group with no entries', JSON.stringify({ result: [{ entries: [life] }, { id: 'rune', entries: [] }] })],
    ['a group without entries', JSON.stringify({ result: [{ entries: [life] }, { id: 'rune', label: 'Rune' }] })],
    ['another shape', JSON.stringify({ error: { code: 6, message: 'Forbidden' } })],
    ['entries without a text', answer({ id: 'explicit.stat_1' })],
  ]
  it.each(useless)("joins the last list with Sidekick's copy, and warns, when the site gives %s", async (_, body) => {
    const get = createGet({ [SITE.poe1]: body, [copyOf('poe1')]: copy })
    const gone = { id: 'explicit.stat_2', text: '# to maximum Mana' }
    expect(await loadSiteStats('poe1', get, [gone])).toEqual([
      gone,
      ...JSON.parse(copy).map(({ id, text }) => ({ id, text })),
    ])
    expect(askedOf(get)).toEqual([SITE.poe1, copyOf('poe1')])
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('WARNING: poe1'))
  })

  it('takes a refusal of the site for an answer', async () => {
    const get = createGet({ [SITE.poe1]: answer(life) })
    await loadSiteStats('poe1', get)
    expect(get).toHaveBeenCalledExactlyOnceWith(SITE.poe1, { takesRefusal: true })
  })

  describe('when the site refuses', () => {
    const load = (body) =>
      loadSiteStats('poe1', createGet({ [SITE.poe1]: new Error('HTTP 403'), [copyOf('poe1')]: body }), [life])

    it("leaves out what can't be read in Sidekick's copy", async () => {
      const added = { id: 'explicit.stat_2', text: 'New' }
      expect(await load(JSON.stringify([null, { id: 'explicit.stat_3' }, added]))).toEqual([life, added])
    })

    // The extension shows a stat that this list doesn't have, so it can be old
    it.each([
      ['is gone', new Error('HTTP 404'), 'HTTP 404'],
      ['is a page', '<!DOCTYPE html>', 'is not valid JSON'],
      ['is no list', '{}', 'has no list of stats'],
    ])("uses the last list alone when Sidekick's copy %s", async (_, body, why) => {
      expect(await load(body)).toEqual([life])
      expect(console.warn.mock.calls).toEqual([
        [expect.stringContaining('HTTP 403')],
        [expect.stringMatching(new RegExp(`^WARNING: poe1: .*Sidekick.*${why}`))],
      ])
    })
  })

  it('keeps the text of the last list where the copy has another, and one entry of a stat with options', async () => {
    const get = createGet({ [SITE.poe1]: new Error('HTTP 403'), [copyOf('poe1')]: copy })
    const last = [
      { id: 'explicit.stat_1', text: '# to Life' },
      { id: 'pseudo.tier', text: 'Tier (#)' },
    ]
    expect(await loadSiteStats('poe1', get, last)).toEqual(last)
  })

  it('gives the same list again when the site refuses twice', async () => {
    const get = createGet({ [SITE.poe1]: new Error('HTTP 403'), [copyOf('poe1')]: copy })
    const first = await loadSiteStats('poe1', get, [{ id: 'explicit.stat_2', text: '# to maximum Mana' }])
    expect(await loadSiteStats('poe1', get, first)).toEqual(first)
  })

  it('stops when the site refuses and there is no last list', async () => {
    const get = createGet({ [SITE.poe2]: new Error('HTTP 403'), [copyOf('poe2')]: copy })
    await expect(loadSiteStats('poe2', get)).rejects.toThrow(/^poe2: .*HTTP 403/)
  })

  it('lets the site itself take a stat away', async () => {
    const get = createGet({ [SITE.poe2]: answer(life) })
    expect(await loadSiteStats('poe2', get, [life, { id: 'explicit.stat_2', text: 'Gone' }])).toEqual([life])
  })
})

describe('loadCategories', () => {
  const url = (game) =>
    `https://raw.githubusercontent.com/Sidekick-Poe/Sidekick/main/data/${game}/en/trade-filters.json`
  const options = [
    { id: '', text: 'Any' },
    { id: 'weapon', text: 'Any Weapon' },
    { id: 'weapon.one', text: 'One-Handed Weapon' },
  ]
  const filters = (category) => JSON.stringify([{ id: 'type_filters', filters: [{ id: 'category', ...category }] }])
  const ofSidekick = options.slice(1)
  // As the last published file has them
  const last = { weapon: { label: 'Weapon', leaves: [] }, 'weapon.bow': { label: 'Bow', leaves: ['weapon.bow'] } }
  const ofLast = [
    { id: 'weapon', text: 'Weapon' },
    { id: 'weapon.bow', text: 'Bow' },
  ]
  const load = (body, ...rest) => loadCategories('poe1', createGet({ [url('poe1')]: body }), ...rest)

  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it('takes them from Sidekick, also when there are last ones, and not the option for any', async () => {
    expect(await load(filters({ options }))).toEqual(ofSidekick)
    expect(await load(filters({ options }), last)).toEqual(ofSidekick)
    expect(console.warn).not.toHaveBeenCalled()
  })

  const useless = [
    ['is gone', new Error('HTTP 404'), 'HTTP 404'],
    ['is a page', '<!DOCTYPE html>', 'is not valid JSON'],
    // What it was before 2026-12-11
    ['has the form of before', filters({ option: { options } }), 'has no list of categories'],
    ['is a record', JSON.stringify({ result: [] }), 'has no list of categories'],
    ['is null', 'null', 'has no list of categories'],
    ['has no options', filters({ options: [] }), 'has no list of categories'],
    ['has only the option for any', filters({ options: options.slice(0, 1) }), 'has no list of categories'],
    [
      'has another name for the text',
      filters({ options: [{ id: 'weapon', label: 'W' }] }),
      'has no list of categories',
    ],
  ]
  it.each(useless)('takes the last ones, and warns, when the file %s', async (_, body, why) => {
    expect(await load(body, last)).toEqual(ofLast)
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(new RegExp(`^WARNING: poe1: .*${why}`)))
  })

  it.each(useless)('stops when the file %s and there are no last ones', async (_, body, why) => {
    for (const none of [undefined, {}, 7]) {
      await expect(load(body, none)).rejects.toThrow(new RegExp(`^poe1: no categories .*${why}`))
    }
  })
})

/** What each host answers, for sources with next to nothing in them. `gone` has patterns of what it no longer has. */
function upstream(gone, status = 404) {
  const names = { 'src/Export/Uniques': ['ring.lua'], 'src/Data': ['ModExplicit.lua', 'ModFoulbornMap.lua'] }
  const listing = Object.entries(names).map(([dir, files]) => [
    new RegExp(`contents/${dir}\\?`),
    JSON.stringify(files.map((name) => ({ name }))),
  ])
  const category = { id: 'category', options: [{ id: 'accessory.ring', text: 'Ring' }] }
  const answers = [
    ...listing,
    [/stat_translations\/$/, '<a href="./a.min.json">'],
    [/stat_translations.*json$/, '[{"ids":["a"]}]'],
    [/trade-filters/, JSON.stringify([{ id: 'type_filters', filters: [category] }])],
    [/pathofexile\.com/, JSON.stringify({ result: [{ entries: [{ id: 'explicit.stat_1', text: 'A' }] }] })],
    [/ring\.lua$/, '[[\nThe Ring\nIron Ring\n]]'],
    [/ModExplicit\.lua$/, '["A"] = { tradeHashes = { [1] = { "A" } } }'],
    [/ModFoulbornMap\.lua$/, '["U"] = { "A" }'],
    [
      /WatchersEye\.lua$/,
      '["Eye"] = { tradeHashes = { [2] = { "B" } } }\n["SublimeVision"] = { tradeHashes = { [3] = { "C" } } }',
    ],
    [/\.lua$/, 'name = "Essence", mods = { ["Ring"] = "A" }'],
    [/crafting_bench_options/, '[{}]'],
    [/min\.json$/, '{"A":{}}'],
  ]
  return async (url) => {
    if (gone.some((pattern) => pattern.test(url))) return new Response('', { status })
    const found = answers.find(([pattern]) => pattern.test(url))
    return found ? new Response(found[1]) : new Response('', { status: 404 })
  }
}

describe('fetchSources with a source that is gone', () => {
  const sizeOf = (source) => source.size ?? Object.keys(source).length
  const fetchFrom = (game, gone, { status, ...options } = {}) => {
    vi.stubGlobal('fetch', upstream(gone, status))
    return fetchSources(game, options)
  }
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const OPTIONAL = [
    ['poe1', 'essences', /essences/],
    ['poe1', 'bench', /crafting_bench_options/],
    ['poe1', 'clusterJewels', /cluster_jewels/],
    ['poe1', 'uniques', /contents\/src\/Export\/Uniques/],
    ['poe1', 'uniques', /ring\.lua$/],
    ['poe1', 'modHashes', /contents\/src\/Data/],
    ['poe1', 'special', /WatchersEye/],
    ['poe2', 'essences', /Essence\.lua/],
    ['poe2', 'emotions', /LiquidEmotions\.lua/],
    ['poe2', 'augments', /augments/],
    ['poe2', 'uniques', /contents\/src\/Export\/Uniques/],
    ['poe2', 'modHashes', /ModExplicit\.lua$/],
  ]

  const shownAs = (name) => (name === 'special' ? "mods of Watcher's Eye" : name)

  it.each(['poe1', 'poe2'])('has something in every source of %s when none is', async (game) => {
    const sources = await fetchFrom(game, [])
    for (const [of, name] of OPTIONAL) if (of === game) expect(sizeOf(sources[name])).toBeGreaterThan(0)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it.each(OPTIONAL)('stops for %s %s without force, and says that force helps', async (game, name, pattern) => {
    await expect(fetchFrom(game, [pattern])).rejects.toThrow(
      new RegExp(`^${game}: no ${shownAs(name)}.* HTTP 404 for .*--force goes on without`),
    )
  })

  it.each(OPTIONAL)('goes on without %s %s with force, and warns', async (game, name, pattern) => {
    const whole = await fetchFrom(game, [])
    const sources = await fetchFrom(game, [pattern], { force: true })
    // The aura mods are in a file of their own, with their hashes
    const auras = game === 'poe1' ? ['Eye', 'SublimeVision'] : []
    if (name === 'modHashes') expect([...sources.modHashes.keys()]).toEqual(auras)
    else expect(sizeOf(sources[name])).toBe(0)
    // Nothing else is lost
    const lostToo = { uniques: ['currentUniques'], modHashes: ['foulborn'], special: ['modHashes'] }[name] ?? []
    for (const other of Object.keys(whole)) {
      if (other !== name && !lostToo.includes(other)) expect(sources[other]).toEqual(whole[other])
    }
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`^WARNING: ${game}: no ${shownAs(name)}.*HTTP 404`)),
    )
  })

  it.each([
    ['mods', /\/mods\.min/],
    ['base items', /base_items/],
    ['translations', /stat_translations/],
  ])('stops without the %s, with force too', async (_, pattern) => {
    for (const game of ['poe1', 'poe2']) {
      await expect(fetchFrom(game, [pattern], { force: true })).rejects.toThrow('HTTP 404')
    }
  })

  it('stops without the categories, with force too, but for the last ones', async () => {
    const [gone, force] = [[/trade-filters/], true]
    await expect(fetchFrom('poe2', gone, { force })).rejects.toThrow('poe2: no categories')
    const lastCategories = { 'accessory.ring': { label: 'Ring', leaves: [] } }
    expect((await fetchFrom('poe2', gone, { lastCategories })).categories).toEqual([
      { id: 'accessory.ring', text: 'Ring' },
    ])
  })

  it('stops for a host that has a problem today, with force too: the source is not gone', async () => {
    vi.useFakeTimers()
    const result = fetchFrom('poe1', [/essences/], { status: 503, force: true }).catch((error) => error.message)
    await vi.runAllTimersAsync()
    expect(await result).toMatch(/HTTP 503/)
    expect(await result).not.toContain('--force')
  })
})

describe('assertNotEmpty', () => {
  const common = {
    baseItems: { B: {} },
    translations: [{}],
    siteStats: [{}],
    categories: [{}],
    uniques: [{}],
    modHashes: new Map([['A', [1]]]),
  }
  const full = {
    poe1: { ...common, essences: { E: {} }, bench: [{}], clusterJewels: { C: {} }, foulborn: new Map([['F', ['A']]]) },
    poe2: { ...common, essences: [{}], emotions: [{}], augments: { R: {} } },
  }

  it('accepts sources that each have something', () => {
    // PoE2 has no bench, cluster jewels or Foulborn mods, and PoE1 no augments or emotions
    expect(() => assertNotEmpty('poe1', { ...full.poe1, augments: {}, emotions: [] })).not.toThrow()
    expect(() =>
      assertNotEmpty('poe2', { ...full.poe2, bench: [], clusterJewels: {}, foulborn: new Map() }),
    ).not.toThrow()
  })

  it.each(
    Object.entries(full).flatMap(([game, sources]) => Object.keys(sources).map((name) => [game, name])),
  )('fails when %s has no %s', (game, name) => {
    const empty = full[game][name] instanceof Map ? new Map() : {}
    expect(() => assertNotEmpty(game, { ...full[game], [name]: empty })).toThrow(`${game}: no ${name} found upstream`)
  })

  const needed = ['baseItems', 'translations', 'siteStats', 'categories']
  it.each(
    Object.entries(full).flatMap(([game, sources]) => Object.keys(sources).map((name) => [game, name])),
  )('with force, only warns when %s has no %s, unless nothing works without it', (game, name) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const empty = full[game][name] instanceof Map ? new Map() : {}
    const check = () => assertNotEmpty(game, { ...full[game], [name]: empty }, { force: true })
    if (needed.includes(name)) expect(check).toThrow(`${game}: no ${name} found upstream`)
    else {
      expect(check).not.toThrow()
      expect(warn).toHaveBeenCalledExactlyOnceWith(`WARNING: ${game}: no ${name} found upstream`)
    }
    warn.mockRestore()
  })
})
