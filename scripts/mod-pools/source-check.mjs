// Tells a broken source from a normal change, by looking at the sources themselves. The lists that the build makes of them
// can't tell: a new league changes more of those than a source that lost a third of its mods.

import {
  ADDED_TAGS,
  CATARINA,
  DEFAULT_TAG,
  DEFENCE_TAG,
  GONE_DOMAINS,
  GUEST_DOMAINS,
  INFLUENCES,
  LOOSE_KINDS,
  LOOSE_UNIQUES,
  MAP_DOMAINS,
  NOT_ITEMS,
  NOT_JEWELS,
  OWN_DOMAINS,
  RETIRED_FAMILIES,
  TYPE,
  UNWEIGHTED_MODS,
  VEILED_TAG,
} from './curated.mjs'

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

const TEXT = { name: 'a text', fits: (value) => typeof value === 'string' }
const NUMBER = { name: 'a number', fits: (value) => typeof value === 'number' }
const YES_OR_NO = { name: 'true or false', fits: (value) => typeof value === 'boolean' }
const RECORD = { name: 'a record', fits: isRecord }
const listOf = (type) => ({
  name: `a list of ${type.plural ?? `${type.name.replace(/^an? /, '')}s`}`,
  fits: (value) => Array.isArray(value) && value.every(type.fits),
})
const recordOf = (type) => ({
  name: `a record of ${type.plural ?? `${type.name.replace(/^an? /, '')}s`}`,
  fits: (value) => isRecord(value) && Object.values(value).every(type.fits),
})
const having = (fields) => ({
  name: `{${Object.keys(fields).join(', ')}}`,
  plural: `{${Object.keys(fields).join(', ')}}`,
  fits: (value) => isRecord(value) && Object.entries(fields).every(([field, { fits }]) => fits(value[field])),
})

const MOD = {
  domain: TEXT,
  generation_type: TEXT,
  spawn_weights: listOf(having({ tag: TEXT, weight: NUMBER })),
  stats: listOf(having({ id: TEXT })),
}
const BASE = {
  name: TEXT,
  item_class: TEXT,
  domain: TEXT,
  release_state: TEXT,
  tags: listOf(TEXT),
  implicits: listOf(TEXT),
}
const ID_AND_TEXT = { id: TEXT, text: TEXT }
const CRAFT = { radiusJewel: YES_OR_NO, mods: recordOf(listOf(TEXT)) }
const COMMON = {
  translations: { ids: listOf(TEXT) },
  siteStats: ID_AND_TEXT,
  categories: ID_AND_TEXT,
  uniques: { name: TEXT, base: TEXT, lines: listOf(TEXT) },
  modHashes: { key: TEXT, value: listOf(NUMBER) },
}
/**
 * The fields that the build needs, of each source of a game. A map has the fields `key` and `value`.
 *
 * Only those that every entry had, but for 1%, on each day from 2026-06-01 to 2026-12-25. Some that the build reads are not
 * in here:
 * - The `text` and `grants_skill_gems` of a mod, the `skills_granted` of a base, the `trade_stats` of a translation, the
 *   `add_explicit_mod` of a bench option, and the texts and stats of an augment: many entries have none. PARTS counts two.
 * - The `properties` of a base, PoE1's `is_essence_only`, and PoE2's `groups`, `adds_tags` and `name`: a build without them
 *   hid no stat (2026-12-28).
 */
export const FIELDS = {
  poe1: {
    mods: { ...MOD, name: TEXT, groups: listOf(TEXT), adds_tags: listOf(TEXT) },
    // Only the viscera need their art, and PoE2 has none
    baseItems: { ...BASE, visual_identity: having({ id: TEXT }) },
    ...COMMON,
    essences: { mods: recordOf(TEXT) },
    bench: { actions: RECORD, item_classes: listOf(TEXT) },
    clusterJewels: { name: TEXT, passive_skills: listOf(having({ tag: TEXT, stat_text: listOf(TEXT) })) },
    foulborn: { key: TEXT, value: listOf(TEXT) },
  },
  poe2: {
    mods: MOD,
    baseItems: BASE,
    ...COMMON,
    essences: CRAFT,
    emotions: CRAFT,
    augments: { categories: recordOf(RECORD) },
  },
}

/**
 * The fields that an entry is nothing without: the build throws on an entry that has none (each taken off half of the entries
 * and built, 2026-12-28), or would write one with no name. An entry without another field is still good for something.
 */
export const NEEDED = {
  baseItems: ['name', 'tags'],
  siteStats: ['id', 'text'],
  categories: ['id', 'text'],
  uniques: ['name', 'base', 'lines'],
  essences: ['mods'],
  emotions: ['mods'],
  bench: ['actions', 'item_classes'],
  augments: ['categories'],
}

const LISTS = ['translations', 'siteStats', 'categories', 'uniques']
/** The sources that are lists. Those of MAPS are maps, and the others are records. */
const LISTS_OF = { poe1: [...LISTS, 'bench'], poe2: [...LISTS, 'essences', 'emotions'] }
const MAPS = ['modHashes', 'foulborn']
const formFor = (game, source) => (MAPS.includes(source) ? 'map' : LISTS_OF[game].includes(source) ? 'list' : 'record')
const EMPTY = { map: () => new Map(), list: () => [], record: () => ({}) }
function formOf(value) {
  if (value instanceof Map) return 'map'
  if (Array.isArray(value)) return 'list'
  return isRecord(value) ? 'record' : typeof value
}

const influenceTag = (influence) => new RegExp(`_${influence}$`)

/**
 * The names that some mod must have: the biggest ones, and those that cost the lists the most. Every other name of namedIn
 * hides 1% of the lists at most when it is gone (each renamed and built, 2026-12-28), and the game may drop it for good. So
 * that is only a warning.
 */
const BIG_TYPES = [TYPE.prefix, TYPE.suffix, TYPE.unique, TYPE.corrupted]
export const MUST_HAVE = {
  poe1: {
    generation_type: [...BIG_TYPES, TYPE.eldritch],
    domain: ['item', 'area', 'jewel', 'crafted'],
    tag: [DEFAULT_TAG, DEFENCE_TAG, NOT_JEWELS.tags],
  },
  // It has no eldritch implicits, and no weights on jewels
  poe2: {
    generation_type: BIG_TYPES,
    domain: ['item', 'area', 'misc', 'desecrated'],
    tag: [DEFAULT_TAG, DEFENCE_TAG],
  },
}

/** At least one of these has to be there. The game may drop one of them, and without all six no influenced mod has a place. */
const ONE_OF = { poe1: { tag: INFLUENCES.map(influenceTag) }, poe2: {} }

/** The names of rules that both games share, and that this game has never had. */
const NOT_IN = {
  poe1: { domain: ['tablet'] },
  poe2: {
    generation_type: [
      ...[TYPE.labyrinth, TYPE.enchantment, TYPE.flaskEnchantment, TYPE.eldritch, TYPE.voyage],
      ...[TYPE.ringAnointment, TYPE.crucible],
    ],
    domain: ['map_relic', 'unveiled', 'delve'],
    tag: [
      ...[CATARINA.tag, VEILED_TAG, NOT_JEWELS.tags],
      ...['crusader', 'eyrie', 'basilisk', 'adjudicator'].map(influenceTag),
    ],
  },
}

const domainsOf = (rules) => rules.flatMap(({ domain }) => domain ?? [])
/**
 * What the build looks for by name in the mods of a game: texts, and patterns that some text has to match. They come from
 * the rules that use them, without those of NOT_IN: a name that is missing every day would hide the one that is lost today.
 */
export function namedIn(game) {
  const guests = GUEST_DOMAINS[game]
  const named = {
    generation_type: Object.values(TYPE),
    domain: [
      ...[...Object.keys(guests), ...Object.values(guests).flat()],
      ...[...OWN_DOMAINS[game], ...LOOSE_UNIQUES[game], ...NOT_ITEMS[game], ...Object.keys(GONE_DOMAINS[game])],
      ...[...MAP_DOMAINS, ...NOT_JEWELS.domains],
      ...[LOOSE_KINDS, UNWEIGHTED_MODS, RETIRED_FAMILIES].flatMap((rules) => domainsOf(rules[game])),
    ],
    tag: [
      ...[DEFAULT_TAG, CATARINA.tag, VEILED_TAG, DEFENCE_TAG, NOT_JEWELS.tags],
      ...INFLUENCES.map(influenceTag),
      ...ADDED_TAGS[game].flatMap(({ tags }) => tags),
    ],
  }
  const once = (names, others = []) => {
    const all = new Map(names.map((name) => [String(name), name]))
    for (const other of others) all.delete(String(other))
    return [...all.values()]
  }
  return Object.fromEntries(Object.entries(named).map(([kind, names]) => [kind, once(names, NOT_IN[game][kind])]))
}

const entriesOf = (source) =>
  source instanceof Map ? [...source].map(([key, value]) => ({ key, value })) : Object.values(source ?? {})

/** What is wrong with a source as a whole, or undefined. */
function findWrongForm(game, source, value) {
  const [wanted, form] = [formFor(game, source), formOf(value)]
  if (value === undefined || value === null) return `${game} ${source}: missing`
  if (form !== wanted) return `${game} ${source}: should be a ${wanted}, and is a ${form}`
  return entriesOf(value).length ? undefined : `${game} ${source}: empty`
}

/** One line for each field that is missing or of another type on over 1% of the entries of its source. */
function findBadFields(game, source, entries) {
  return Object.entries(FIELDS[game][source]).flatMap(([field, { name, fits }]) => {
    let [missing, other] = [0, 0]
    for (const entry of entries) {
      const value = entry?.[field]
      if (value === undefined || value === null) missing++
      else if (!fits(value)) other++
    }
    if ((missing + other) * 100 <= entries.length) return []
    const counts = `Missing on ${missing} and of another type on ${other} of ${entries.length} entries`
    return [{ field, line: `${game} ${source}: ${field} should be ${name}. ${counts}` }]
  })
}

/** What no mod has of namedIn, as checkSources returns it. `skip` has the fields that are broken as a whole. */
function findLostNames(game, mods, skip) {
  const found = { generation_type: new Set(), domain: new Set(), tag: new Set() }
  for (const mod of mods) {
    found.generation_type.add(mod?.generation_type)
    found.domain.add(mod?.domain)
    for (const weight of Array.isArray(mod?.spawn_weights) ? mod.spawn_weights : []) found.tag.add(weight?.tag)
  }
  const shown = (name) => (typeof name === 'string' ? `"${name}"` : String(name))
  const [problems, warnings] = [[], []]
  for (const [kind, names] of Object.entries(namedIn(game))) {
    if (skip.has(kind === 'tag' ? 'spawn_weights' : kind)) continue
    const isThere = (name) =>
      typeof name === 'string' ? found[kind].has(name) : [...found[kind]].some((value) => name.test(value))
    const lost = names.filter((name) => !isThere(name)).map(shown)
    const needed = new Set(MUST_HAVE[game][kind].map(shown))
    const isNeeded = (name) => needed.has(name)
    for (const name of lost.filter(isNeeded)) {
      problems.push(`${game} mods: none of ${mods.length} has the ${kind} ${name}, which the build needs`)
    }
    const oneOf = (ONE_OF[game][kind] ?? []).map(shown)
    const isAllGone = oneOf.length > 0 && oneOf.every((name) => lost.includes(name))
    if (isAllGone) {
      const all = oneOf.join(', ')
      problems.push(`${game} mods: none of ${mods.length} has the ${kind} ${all}, and the build needs one of them`)
    }
    const others = lost.filter((name) => !isNeeded(name) && !(isAllGone && oneOf.includes(name)))
    if (others.length) warnings.push(`${game} mods: no mod has the ${kind} ${others.join(', ')}, which some rule names`)
  }
  return { problems, warnings }
}

const MAX_NAMED = 5
function nameSome(names) {
  const more = names.length > MAX_NAMED ? ` and ${names.length - MAX_NAMED} more` : ''
  return `${names.slice(0, MAX_NAMED).join(', ')}${more}`
}

/** An entry as the rules can read it: without the fields that don't fit, or undefined when it needs one of those. */
function readEntry(source, fields, entry) {
  if (!isRecord(entry)) return { bad: [] }
  const bad = Object.keys(fields).filter((field) => !fields[field].fits(entry[field]))
  if (!bad.length) return { entry, bad }
  if (bad.some((field) => NEEDED[source]?.includes(field))) return { bad }
  return { entry: Object.fromEntries(Object.entries(entry).filter(([field]) => !bad.includes(field))), bad }
}

/** All entries of a source that has the right form, as `readable`, and the names of those with something wrong. */
function readEntries(game, source, value) {
  const form = formFor(game, source)
  const all = form === 'map' ? [...value] : Object.entries(value)
  const nameOf = ([key, entry]) => (form === 'list' ? (entry?.name ?? entry?.id ?? `number ${Number(key) + 1}`) : key)
  const [kept, leftOut, gaps] = [[], [], []]
  for (const pair of all) {
    const [key, item] = pair
    const { entry, bad } = readEntry(source, FIELDS[game][source], form === 'map' ? { key, value: item } : item)
    if (!entry) leftOut.push(nameOf(pair))
    else kept.push([key, form === 'map' ? entry.value : entry])
    if (entry && bad.length) gaps.push({ name: nameOf(pair), bad })
  }
  const isWhole = !leftOut.length && !gaps.length
  const made = () =>
    form === 'map' ? new Map(kept) : form === 'list' ? kept.map(([, e]) => e) : Object.fromEntries(kept)
  return { count: all.length, leftOut, gaps, readable: isWhole ? value : made() }
}

/**
 * Looks at the sources, from fetchSources: `{problems, warnings}`, as lines. A problem is a source of another form, a field
 * that the build can't read, over 1% broken entries in all, or one of MUST_HAVE that is gone. Needs no files of the build
 * before.
 */
export function checkSources(fetched) {
  const { game } = fetched
  const [problems, warnings] = [[], []]
  for (const source of Object.keys(FIELDS[game])) {
    const wrongForm = findWrongForm(game, source, fetched[source])
    if (wrongForm) {
      problems.push(wrongForm)
      continue
    }
    const entries = entriesOf(fetched[source])
    const bad = findBadFields(game, source, entries)
    problems.push(...bad.map(({ line }) => line))
    if (!bad.length) {
      // Each field can be missing on 1% of the entries, but not each on another 1%
      const { count, leftOut, gaps } = readEntries(game, source, fetched[source])
      const broken = [...leftOut, ...gaps.map(({ name }) => name)]
      if (broken.length * 100 > count) {
        const what = 'have a field that is missing or of another type'
        problems.push(`${game} ${source}: ${broken.length} of ${count} entries ${what}: ${nameSome(broken)}`)
      }
    }
    if (source !== 'mods') continue
    const lost = findLostNames(game, entries, new Set(bad.map(({ field }) => field)))
    problems.push(...lost.problems)
    warnings.push(...lost.warnings)
  }
  return { problems, warnings }
}

/**
 * Makes the sources readable, as the rules would throw on some of the entries that don't fit FIELDS: `{sources, warnings}`.
 * An entry without one of NEEDED is left out, and any other loses the field that doesn't fit. A source of another form has
 * nothing that fits. Up to 1% of the entries can be like that. With more, checkSources has a problem.
 */
export function leaveOutMisfits(fetched) {
  const { game } = fetched
  const sources = { ...fetched }
  const warnings = []
  for (const source of Object.keys(FIELDS[game])) {
    const form = formFor(game, source)
    if (formOf(fetched[source]) !== form) {
      sources[source] = EMPTY[form]()
      continue
    }
    const read = readEntries(game, source, fetched[source])
    sources[source] = read.readable
    if (read.leftOut.length) {
      const why = `entries left out, as the build can't read them: ${nameSome(read.leftOut)}`
      warnings.push(`${game} ${source}: ${read.leftOut.length} of ${read.count} ${why}`)
    }
    if (read.gaps.length) {
      const fields = [...new Set(read.gaps.flatMap(({ bad }) => bad))].join(', ')
      const names = nameSome(read.gaps.map(({ name }) => name))
      warnings.push(
        `${game} ${source}: ${read.gaps.length} of ${read.count} entries used without their ${fields}: ${names}`,
      )
    }
  }
  return { sources, warnings }
}

/** Parts of a source that only some entries have, and that cost many stats when they are gone: how many there are. */
const PARTS = {
  poe1: {
    'bench.add_explicit_mod': ({ bench }) => entriesOf(bench).filter((option) => option.actions.add_explicit_mod),
  },
  poe2: {
    'augments.stat_text': ({ augments }) =>
      entriesOf(augments)
        .flatMap((augment) => entriesOf(augment.categories))
        .filter((part) => part.stat_text?.length),
  },
}

/** How many entries each source has that the build can read, and each of PARTS. */
export function sizesOf(fetched) {
  const { game } = fetched
  const { sources } = leaveOutMisfits(fetched)
  return Object.fromEntries([
    ...Object.keys(FIELDS[game]).map((source) => [source, entriesOf(sources[source]).length]),
    ...Object.entries(PARTS[game]).map(([part, find]) => [part, find(sources).length]),
  ])
}

/** One line for each size that is over 10% lower than last time. The biggest real drop so far was 3%. */
export const checkSizes = (game, last = {}, sizes) =>
  Object.entries(last)
    .filter(([source, before]) => source in sizes && sizes[source] * 10 < before * 9)
    .map(([source, before]) => `${game} ${source}: ${before} last time, ${sizes[source]} now`)
