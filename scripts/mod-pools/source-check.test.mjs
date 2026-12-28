import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TAG, INFLUENCES, TYPE } from './curated.mjs'
import {
  FIELDS,
  MUST_HAVE,
  NEEDED,
  checkSizes,
  checkSources,
  leaveOutMisfits,
  namedIn,
  sizesOf,
} from './source-check.mjs'
import { fetchSources, joinSources } from './sources.mjs'

const GAMES = ['poe1', 'poe2']
const times = (count, make) => Array.from({ length: count }, (_, i) => make(i))
const byNumber = (list) => Object.fromEntries(list.map((entry, i) => [`Id${i}`, entry]))
const COUNT = 100

/** A text that a name of the build stands for: the name, or something that its pattern matches. */
const SAMPLES = [
  'x_implicit',
  'enchantment',
  'flask_enchantment_x',
  'scourge_x',
  'x_veiled_prefix',
  'str_armour',
  'jewel',
]
const sampleOf = (name) =>
  typeof name === 'string' ? name : [...SAMPLES, `x${name.source.slice(0, -1)}`].find((text) => name.test(text))

/** Sources without a fault, with 100 or more entries each. */
function healthy(game) {
  const names = namedIn(game)
  const at = (kind, i) => sampleOf(names[kind][i % names[kind].length])
  const mod = (i) => ({
    domain: at('domain', i),
    generation_type: at('generation_type', i),
    name: '',
    groups: [],
    adds_tags: [],
    spawn_weights: [{ tag: at('tag', i), weight: 1 }],
    stats: [{ id: 'stat', min: 1, max: 1 }],
  })
  const base = () => ({
    ...{ name: 'Iron Ring', item_class: 'Ring', domain: 'item', release_state: 'released' },
    ...{ tags: ['default'], implicits: [], visual_identity: { id: 'IronRing' } },
  })
  const stat = (i) => ({ id: `explicit.stat_${i}`, text: 'Text' })
  const craft = () => ({ name: 'Essence', radiusJewel: false, mods: { Ring: ['Id0'] } })
  const hashes = new Map(times(COUNT, (i) => [`Id${i}`, [i]]))
  const common = {
    game,
    mods: byNumber(times(COUNT, mod)),
    baseItems: byNumber(times(COUNT, base)),
    translations: times(COUNT, () => ({ ids: ['stat'] })),
    siteStats: times(COUNT, stat),
    categories: times(COUNT, stat),
    uniques: times(COUNT, () => ({ name: 'U', base: 'Iron Ring', lines: [] })),
    modHashes: hashes,
  }
  if (game === 'poe2') {
    const augment = () => ({ categories: { Ring: { stat_text: ['Text'] } } })
    const crafts = times(COUNT, craft)
    return { ...common, essences: crafts, emotions: crafts, augments: byNumber(times(COUNT, augment)) }
  }
  return {
    ...common,
    essences: byNumber(times(COUNT, () => ({ mods: { Ring: 'Id0' } }))),
    bench: times(COUNT, () => ({ actions: { add_explicit_mod: 'Id0' }, item_classes: ['Ring'] })),
    clusterJewels: byNumber(times(COUNT, () => ({ name: 'C', passive_skills: [{ tag: 'a', stat_text: ['b'] }] }))),
    foulborn: new Map(times(COUNT, (i) => [`U${i}`, ['Text']])),
  }
}

/** Changes the first entries of a source. */
function changeFirst(fetched, source, count, change) {
  const entries = fetched[source]
  const isMap = entries instanceof Map
  let left = count
  const changed = (isMap ? [...entries] : Object.entries(entries)).map(([key, entry]) => {
    if (left-- <= 0) return [key, entry]
    return isMap ? Object.values(change({ key, value: entry })) : [key, change(entry)]
  })
  const next = isMap
    ? new Map(changed)
    : Array.isArray(entries)
      ? changed.map(([, e]) => e)
      : Object.fromEntries(changed)
  return { ...fetched, [source]: next }
}
const without = (field) => (entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => key !== field))
const change = (field, value) => (entry) => ({ ...entry, [field]: value(entry[field]) })

const FIELDS_OF = GAMES.flatMap((game) =>
  Object.entries(FIELDS[game]).flatMap(([source, fields]) => Object.keys(fields).map((field) => [game, source, field])),
)

const problemsOf = (fetched) => checkSources(fetched).problems

describe('checkSources', () => {
  it.each(GAMES)('has nothing against whole sources of %s', (game) => {
    expect(checkSources(healthy(game))).toEqual({ problems: [], warnings: [] })
  })

  it.each(
    FIELDS_OF.filter(([, , field]) => !['key', 'value'].includes(field)),
  )('refuses %s %s when over 1%% have no %s', (game, source, field) => {
    const lines = (count) => problemsOf(changeFirst(healthy(game), source, count, without(field)))
    expect(lines(1)).toEqual([])
    expect(lines(2)).toEqual([
      expect.stringMatching(new RegExp(`^${game} ${source}: ${field} .*[Mm]issing on 2 .* 100`)),
    ])
  })

  it.each(
    FIELDS_OF.filter(([, , field]) => field !== 'key'),
  )('refuses %s %s when over 1%% have a %s of another type', (game, source, field) => {
    const lines = (count) =>
      problemsOf(
        changeFirst(
          healthy(game),
          source,
          count,
          change(field, () => 7),
        ),
      )
    expect(lines(1)).toEqual([])
    expect(lines(2)).toEqual([
      expect.stringMatching(new RegExp(`^${game} ${source}: ${field} .*another type on 2 .* 100`)),
    ])
  })

  const all = (source, field, value) => problemsOf(changeFirst(healthy('poe1'), source, Infinity, change(field, value)))

  it('looks into the lists', () => {
    expect(all('mods', 'spawn_weights', (list) => list.map(({ tag, weight }) => ({ name: tag, weight })))).toEqual([
      'poe1 mods: spawn_weights should be a list of {tag, weight}. Missing on 0 and of another type on 100 of 100 entries',
    ])
    expect(all('mods', 'spawn_weights', () => ({ ring: 1 }))).toHaveLength(1)
    expect(all('baseItems', 'tags', () => [1])).toHaveLength(1)
  })

  it('refuses an entry that is no object', () => {
    const fetched = healthy('poe1')
    expect(problemsOf({ ...fetched, translations: times(COUNT, () => null) })).toEqual([
      expect.stringContaining('poe1 translations: ids'),
    ])
  })

  const rename = (kind, from) => (mod) => {
    const renamed = (text) => ((typeof from === 'string' ? text === from : from.test(text)) ? 'renamed' : text)
    if (kind !== 'tag') return { ...mod, [kind]: renamed(mod[kind]) }
    return { ...mod, spawn_weights: mod.spawn_weights.map(({ tag, weight }) => ({ tag: renamed(tag), weight })) }
  }
  const NAMES = GAMES.flatMap((game) =>
    Object.entries(namedIn(game)).flatMap(([kind, names]) => names.map((name) => [game, kind, name])),
  )
  const isBig = ([game, kind, name]) => MUST_HAVE[game][kind].map(String).includes(String(name))

  it.each(NAMES.filter(isBig))('refuses %s mods without the %s %s', (game, kind, name) => {
    const { problems } = checkSources(changeFirst(healthy(game), 'mods', Infinity, rename(kind, name)))
    const shown = typeof name === 'string' ? `"${name}"` : String(name)
    expect(problems).toContain(`${game} mods: none of 100 has the ${kind} ${shown}, which the build needs`)
  })

  it.each(NAMES.filter((entry) => !isBig(entry)))('only warns when no %s mod has the %s %s', (game, kind, name) => {
    const { problems, warnings } = checkSources(changeFirst(healthy(game), 'mods', Infinity, rename(kind, name)))
    expect(problems).toEqual([])
    expect(warnings).toEqual([expect.stringMatching(new RegExp(`^${game} mods: no mod has the ${kind} `))])
    expect(warnings[0]).toContain(String(name))
  })

  const renameAll = (names) => (mod) => names.reduce((left, name) => rename('tag', name)(left), mod)
  it('needs one of the influence tags of poe1, and any of them', () => {
    const influences = namedIn('poe1').tag.filter((tag) => INFLUENCES.some((name) => String(tag) === `/_${name}$/`))
    expect(influences).toHaveLength(6)
    const check = (names) => checkSources(changeFirst(healthy('poe1'), 'mods', Infinity, renameAll(names)))
    const five = check(influences.slice(1))
    expect(five.problems).toEqual([])
    expect(five.warnings).toHaveLength(1)
    const all = check(influences)
    expect(all.problems).toEqual([
      'poe1 mods: none of 100 has the tag /_shaper$/, /_elder$/, /_crusader$/, /_eyrie$/, /_basilisk$/, /_adjudicator$/, and the build needs one of them',
    ])
    expect(all.warnings).toEqual([])
  })

  it('refuses a source when over 1% of its entries are broken, each in another way', () => {
    const line = (source) =>
      `poe1 ${source}: 2 of 100 entries have a field that is missing or of another type: Id0, Id1`
    // These two would still be used, without the field
    const { mods } = healthy('poe1')
    const gaps = { ...mods, Id0: without('domain')(mods.Id0), Id1: without('stats')(mods.Id1) }
    expect(problemsOf({ ...healthy('poe1'), mods: gaps })).toEqual([line('mods')])
    const broken = changeFirst(healthy('poe1'), 'baseItems', 1, without('name'))
    expect(problemsOf(broken)).toEqual([])
    broken.baseItems.Id1 = without('tags')(broken.baseItems.Id1)
    expect(problemsOf(broken)).toEqual([line('baseItems')])
  })

  it('refuses another spelling', () => {
    expect(all('mods', 'generation_type', (type) => (type === 'prefix' ? 'Prefix' : type))).toEqual([
      'poe1 mods: none of 100 has the generation_type "prefix", which the build needs',
    ])
  })

  it('says a field that is gone once, not for each of its values', () => {
    expect(all('mods', 'generation_type', () => 1)).toHaveLength(1)
    expect(problemsOf(changeFirst(healthy('poe2'), 'mods', Infinity, without('domain')))).toHaveLength(1)
  })
})

/** Sources that joinSources takes. */
function whole(game) {
  const fetched = healthy(game)
  const mods = Object.fromEntries(Object.entries(fetched.mods).map(([id, mod]) => [id, { ...mod, text: 'Text' }]))
  return { special: [], foulborn: new Map(), ...fetched, mods }
}

describe('a source of another form', () => {
  const SOURCES = GAMES.flatMap((game) => Object.keys(FIELDS[game]).map((source) => [game, source]))
  it.each(SOURCES)('is refused by its name: %s %s', (game, source) => {
    const fetched = healthy(game)
    const lines = (value) => problemsOf({ ...fetched, [source]: value })
    const { constructor } = fetched[source]
    expect(lines(undefined)).toEqual([`${game} ${source}: missing`])
    expect(lines(null)).toEqual([`${game} ${source}: missing`])
    expect(lines(new constructor())).toEqual([expect.stringMatching(`^${game} ${source}: empty`)])
    expect(lines(constructor === Array ? { a: {} } : [{}, {}])).toEqual([
      expect.stringMatching(new RegExp(`^${game} ${source}: should be a (list|record|map), and is a (list|record)$`)),
    ])
    expect(lines('Not found')).toEqual([expect.stringMatching(/, and is a string$/)])
  })

  it.each(SOURCES)('stops joinSources with an error that says so: %s %s', (game, source) => {
    const fetched = whole(game)
    for (const value of [undefined, {}, new Map(), [], 7]) {
      expect(() => joinSources({ ...fetched, [source]: value })).toThrow(new RegExp(`^${game}: .*${source}`))
    }
  })
})

describe('entries with a gap', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())
  const add = (fetched, source, entry) => {
    const entries = fetched[source]
    if (entries instanceof Map) return { ...fetched, [source]: new Map([...entries, ['Broken', entry]]) }
    return { ...fetched, [source]: Array.isArray(entries) ? [entry, ...entries] : { Broken: entry, ...entries } }
  }
  const sizeOf = (source) => source.size ?? Object.keys(source).length
  const joined = (fetched) => {
    console.warn.mockClear()
    const sources = joinSources(fetched)
    return { sources, warnings: console.warn.mock.calls.map(([line]) => line) }
  }

  it.each(GAMES)('leaves nothing out of whole sources of %s', (game) => {
    const fetched = whole(game)
    const { sources, warnings } = joined(fetched)
    expect(warnings).toEqual([])
    for (const source of Object.keys(FIELDS[game]).filter((name) => name !== 'uniques')) {
      expect(sources[source]).toBe(fetched[source])
    }
  })

  const isNeeded = ([, source, field]) => NEEDED[source]?.includes(field)
  it.each(
    FIELDS_OF.filter((entry) => !isNeeded(entry) && entry[2] !== 'key'),
  )('keeps an entry of %s %s without the %s, or with another type of it', (game, source, field) => {
    const fetched = whole(game)
    const valueOf = (left) => (left instanceof Map ? [...left][0][1] : (Object.values(left)[0] ?? {})[field])
    for (const edit of [without(field), change(field, () => null), change(field, () => 7)]) {
      const { sources, warnings } = leaveOutMisfits(changeFirst(fetched, source, 1, edit))
      expect(sizeOf(sources[source])).toBe(COUNT)
      expect(valueOf(sources[source])).toBe(undefined)
      expect(warnings).toEqual([
        expect.stringMatching(new RegExp(`^${game} ${source}: 1 of 100 entries .*${field}.*: \\S`)),
      ])
      expect(problemsOf(changeFirst(fetched, source, 1, edit))).toEqual([])
    }
  })

  it.each(FIELDS_OF.filter(isNeeded))('leaves an entry of %s %s out without the %s', (game, source, field) => {
    for (const edit of [without(field), change(field, () => 7)]) {
      const { sources } = leaveOutMisfits(changeFirst(whole(game), source, 1, edit))
      expect(sizeOf(sources[source])).toBe(COUNT - 1)
    }
  })

  // A null in a map is a value that doesn't fit, as above
  const isMap = (source) => 'key' in (FIELDS.poe1[source] ?? {})
  const NULLS = GAMES.flatMap((game) =>
    Object.keys(FIELDS[game])
      .filter((source) => !isMap(source))
      .map((source) => [game, source, null]),
  )
  const [base, unique] = ['baseItems', 'uniques']
  const whole1 = healthy('poe1')
  const [aBase, aUnique, anOption] = [whole1.baseItems.Id0, whole1.uniques[0], whole1.bench[0]]
  const GAPS = GAMES.flatMap((game) => [
    ...['name', 'tags'].map((field) => [game, base, without(field)(aBase)]),
    ...['name', 'base', 'lines'].map((field) => [game, unique, without(field)(aUnique)]),
  ])
  it.each([
    ...NULLS,
    ...GAPS,
    ['poe1', 'bench', without('actions')(anOption)],
  ])('leaves a broken entry out, with a warning: %s %s %j', (game, source, entry) => {
    const fetched = whole(game)
    const { sources, warnings } = joined(add(fetched, source, entry))
    expect(warnings).toEqual([
      expect.stringMatching(new RegExp(`^WARNING: ${game} ${source}: 1 of ${COUNT + 1} entries left out.*: \\S`)),
    ])
    const plain = joined(fetched).sources
    expect(sizeOf(sources[source])).toBe(sizeOf(plain[source]))
  })

  it('names a few of them', () => {
    const fetched = whole('poe1')
    const broken = changeFirst(fetched, 'baseItems', 9, without('tags'))
    expect(leaveOutMisfits(broken).warnings).toEqual([
      "poe1 baseItems: 9 of 100 entries left out, as the build can't read them: Id0, Id1, Id2, Id3, Id4 and 4 more",
    ])
    const uniques = [{ name: 'Goldrim' }, null, ...fetched.uniques]
    expect(leaveOutMisfits({ ...fetched, uniques }).warnings).toEqual([expect.stringMatching(/: Goldrim, number 2$/)])
  })
})

describe('sizes', () => {
  it.each(GAMES)('counts the entries of every source of %s', (game) => {
    const sizes = sizesOf(healthy(game))
    const part = game === 'poe1' ? 'bench.add_explicit_mod' : 'augments.stat_text'
    expect(Object.keys(sizes)).toEqual([...Object.keys(FIELDS[game]), part])
    expect(new Set(Object.values(sizes))).toEqual(new Set([COUNT]))
  })

  it('counts the bench options with a mod, and the augments with a text', () => {
    const lost = (game, source, edit) => {
      const fetched = healthy(game)
      const changed = (count) => sizesOf(changeFirst(fetched, source, count, edit))
      expect(checkSizes(game, sizesOf(fetched), changed(10))).toEqual([])
      return checkSizes(game, sizesOf(fetched), changed(11))
    }
    expect(lost('poe1', 'bench', change('actions', without('add_explicit_mod')))).toEqual([
      'poe1 bench.add_explicit_mod: 100 last time, 89 now',
    ])
    const withoutText = change('categories', ({ Ring }) => ({ Ring: without('stat_text')(Ring) }))
    expect(lost('poe2', 'augments', withoutText)).toEqual(['poe2 augments.stat_text: 100 last time, 89 now'])
  })

  it('counts nothing in a source that is missing', () => {
    expect(sizesOf({ game: 'poe1' })).toMatchObject({ mods: 0, bench: 0, 'bench.add_explicit_mod': 0 })
    expect(sizesOf({ game: 'poe2', augments: { A: null } })).toMatchObject({ augments: 0, 'augments.stat_text': 0 })
  })

  it('counts what is left without the broken entries', () => {
    const broken = changeFirst(healthy('poe1'), 'baseItems', 11, without('tags'))
    expect(checkSizes('poe1', sizesOf(healthy('poe1')), sizesOf(broken))).toEqual([
      'poe1 baseItems: 100 last time, 89 now',
    ])
    const nulls = changeFirst(healthy('poe1'), 'bench', 7, () => null)
    expect(sizesOf(nulls)).toMatchObject({ bench: 93, 'bench.add_explicit_mod': 93 })
  })

  it('takes 10% fewer for a normal change, and 11% for a broken source', () => {
    const last = { mods: 100, bench: 100 }
    expect(checkSizes('poe1', last, { mods: 90, bench: 200 })).toEqual([])
    expect(checkSizes('poe1', last, { mods: 89, bench: 0 })).toEqual([
      'poe1 mods: 100 last time, 89 now',
      'poe1 bench: 100 last time, 0 now',
    ])
  })

  it('skips a source that the last file does not know, and one that is no source any more', () => {
    expect(checkSizes('poe1', { old: 100 }, { mods: 1 })).toEqual([])
    expect(checkSizes('poe1', undefined, { mods: 1 })).toEqual([])
  })
})

describe('the names', () => {
  // A new comparison with a word has to use a name that is checked
  const code = fs
    .readdirSync(import.meta.dirname)
    .filter((name) => name.endsWith('.mjs') && !/test/.test(name))
    .map((name) => [name, fs.readFileSync(path.join(import.meta.dirname, name), 'utf8')])
  const literals = (field) =>
    code.flatMap(([name, text]) =>
      [...text.matchAll(new RegExp(String.raw`\b${field} [!=]== '([^']+)'`, 'g'))].map(([, word]) => [name, word]),
    )

  it('are not written out where the code compares types and tags', () => {
    expect(['type', 'generation_type', 'tag'].flatMap(literals)).toEqual([])
  })

  it('have every domain that the code compares with', () => {
    const known = new Set(GAMES.flatMap((game) => namedIn(game).domain))
    expect(literals('domain').length).toBeGreaterThan(5)
    expect(literals('domain').filter(([, word]) => !known.has(word))).toEqual([])
  })

  it('are of one game or of both', () => {
    // Shared by the rules, and only one of the games has them
    const [poe1, poe2] = GAMES.map((game) => Object.values(namedIn(game)).flat().map(String))
    for (const name of ['tablet']) expect([poe1.includes(name), poe2.includes(name)]).toEqual([false, true])
    for (const name of ['delve', 'blight_tower', String(TYPE.eldritch), '/_crusader$/']) {
      expect([poe1.includes(name), poe2.includes(name)]).toEqual([true, false])
    }
    for (const name of ['prefix', 'desecrated', '/_shaper$/']) expect([...poe1, ...poe2]).toContain(name)
  })

  it('have all of the ones that must be there', () => {
    for (const game of GAMES) {
      const named = namedIn(game)
      for (const [kind, names] of Object.entries(MUST_HAVE[game])) {
        expect(named[kind].map(String)).toEqual(expect.arrayContaining(names.map(String)))
      }
      expect(MUST_HAVE[game].generation_type).toEqual(expect.arrayContaining([TYPE.prefix, TYPE.suffix, TYPE.unique]))
      expect(MUST_HAVE[game].tag).toContain(DEFAULT_TAG)
    }
  })
})

// The downloads of `npm run build-mod-pools -- --cache <dir>`. Without them these are skipped, as in CI.
const CACHE = process.env.MOD_POOLS_CACHE
describe.skipIf(!CACHE || !fs.existsSync(CACHE)).each(GAMES)('the real sources of %s', (game) => {
  const load = async () => {
    const offline = () => Promise.reject(new Error('not in the cache'))
    const real = globalThis.fetch
    globalThis.fetch = offline
    try {
      return await fetchSources(game, { cacheDir: CACHE })
    } finally {
      globalThis.fetch = real
    }
  }
  const sources = load()
  sources.catch(() => {}) // the tests tell

  // A name that is missing every day would hide the one that went missing today
  it('pass without a warning, and all of their entries can be read', async () => {
    expect(checkSources(await sources)).toEqual({ problems: [], warnings: [] })
    expect(leaveOutMisfits(await sources).warnings).toEqual([])
  })

  const cases = [
    ['mods', 'spawn_weights', without('spawn_weights')],
    [
      'mods',
      'spawn_weights',
      change('spawn_weights', (list) => Object.fromEntries(list.map((w) => [w.tag, w.weight]))),
    ],
    ['mods', 'generation_type', without('generation_type')],
    ['mods', 'generation_type', change('generation_type', () => 1)],
    ['mods', '"prefix"', change('generation_type', (type) => (type === 'prefix' ? 'Prefix' : type))],
    ['baseItems', 'tags', without('tags')],
    ['baseItems', 'item_class', without('item_class')],
  ]
  it.each(cases)('are refused with a change in %s: %s', async (source, what, edit) => {
    const lines = problemsOf(changeFirst(await sources, source, Infinity, edit))
    expect(lines).toEqual([expect.stringContaining(what)])
    expect(lines[0]).toContain(`${game} ${source}: `)
  })

  it('are refused without the mods of the bench, or the texts of the augments', async () => {
    const whole = await sources
    const [source, edit] =
      game === 'poe1'
        ? ['bench', change('actions', without('add_explicit_mod'))]
        : [
            'augments',
            change('categories', (byTarget) =>
              Object.fromEntries(
                Object.entries(byTarget).map(([target, part]) => [target, without('stat_text')(part)]),
              ),
            ),
          ]
    const changed = changeFirst(whole, source, Infinity, edit)
    expect(checkSizes(game, sizesOf(whole), sizesOf(changed))).toEqual([expect.stringMatching(/ last time, 0 now$/)])
  })

  it('are refused with 30% of the mods missing', async () => {
    const whole = await sources
    const mods = Object.fromEntries(Object.entries(whole.mods).filter((_, i) => i % 10 > 2))
    expect(checkSizes(game, sizesOf(whole), sizesOf({ ...whole, mods }))).toEqual([
      expect.stringContaining(`${game} mods: `),
    ])
  })
})
