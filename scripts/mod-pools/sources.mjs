// Downloads the upstream game data the mod pools are built from.

import tierData from '../build-tier-data.js'
import { GENERATED_UNIQUES } from './curated.mjs'
import { createDownloader } from './download.mjs'
import { parseCrafts, parseCurrentUniques, parseModHashes, parseStringLists, parseUniques } from './lua.mjs'
import { leaveOutMisfits } from './source-check.mjs'
import { loadChecked, loadCultivated, loadSlots, loadSnapshot } from './slots.mjs'
import { bareSiteId } from './stats.mjs'

const { assertUpstreamSane, SOURCES: REPOE } = tierData

const POB_REPOS = { poe1: 'PathOfBuilding', poe2: 'PathOfBuilding-PoE2' }
const SIDEKICK = 'https://raw.githubusercontent.com/Sidekick-Poe/Sidekick/main/data/'
const sidekickUrl = (game, file) => `${SIDEKICK}${game}/en/${file}.json`
// Mirrors getTradeUrls() in src/shared/endpoints.ts, which a script can't import
const SITE_STATS = {
  poe1: 'https://www.pathofexile.com/api/trade/data/stats',
  poe2: 'https://www.pathofexile.com/api/trade2/data/stats',
}
// Lines of a unique's block that describe the item, not a modifier. "Historic" is a real mod text.
const ITEM_FLAGS = new Set([
  'Corrupted',
  'Eater of Worlds Item',
  'Elder Item',
  'Mirrored',
  'Searing Exarch Item',
  'Shaper Item',
])

// What Watcher's Eye always has. Path of Building's Generated.lua builds the unique from these and the aura mods.
const WATCHERS_EYE_LINES = [
  '(4-6)% increased maximum Energy Shield',
  '(4-6)% increased maximum Life',
  '(4-6)% increased maximum Mana',
]

// Path of Building writes "Maelstrom Staff" for "Maelström Staff", and tags some bases "(Armour/Evasion)"
const baseKey = (line) =>
  line
    .replace(/ \([^()]*\/[^()]*\)$/, '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')

/**
 * A block can name several bases, anywhere in it. Takes parsed uniques and moves those lines to
 * `bases`, spelled as in `baseNames`. `bases` is empty when the block names no known base.
 */
export function createBaseResolver(baseNames) {
  const known = new Map([...baseNames].map((name) => [baseKey(name), name]))
  return ({ name, base, lines, implicits }) => {
    const bases = new Set()
    const rest = []
    for (const line of [base, ...lines]) {
      const found = known.get(baseKey(line))
      if (found) bases.add(found)
      else if (!ITEM_FLAGS.has(line)) rest.push(line)
    }
    return { name, bases: [...bases], lines: rest, implicits }
  }
}

/**
 * The two uniques made of the aura mods in WatchersEye.lua. Its SummonArbalist mods are Vorana's March's. One without
 * mods is left out, and then the site's own list stays for it.
 */
export function auraUniques(modIds) {
  const vision = modIds.filter((id) => id.startsWith('SublimeVision'))
  const eye = modIds.filter((id) => !/^(SublimeVision|SummonArbalist)/.test(id))
  const bases = ['Prismatic Jewel']
  const uniques = [
    { name: "Watcher's Eye", bases, always: WATCHERS_EYE_LINES, mods: eye },
    { name: 'Sublime Vision', bases, always: [], mods: vision },
  ]
  return uniques.flatMap(({ name, always, mods }) => {
    if (mods.length) return [{ name, bases, lines: [...always, ...mods] }]
    console.warn(`WARNING: poe1: no mods found upstream for ${name}, so it is left out`)
    return []
  })
}

/** The other uniques Path of Building writes in code. curated.mjs says which mods they have. */
export const generatedUniques = (game) => GENERATED_UNIQUES[game].map((unique) => ({ lines: [], ...unique }))

const COMMON = ['baseItems', 'translations', 'siteStats', 'categories', 'uniques', 'modHashes', 'essences']
const REQUIRED = {
  poe1: [...COMMON, 'bench', 'clusterJewels', 'foulborn'],
  poe2: [...COMMON, 'emotions', 'augments'],
}

// Without one of these there is nothing to build, or every stat would show on every item
const NEEDED = ['mods', 'baseItems', 'translations', 'siteStats', 'categories']

/** Stops the build when a source of the game came back empty. `force` goes on without it when the build can. */
export function assertNotEmpty(game, sources, { force = false } = {}) {
  for (const name of REQUIRED[game]) {
    const source = sources[name]
    if (source.size ?? Object.keys(source).length) continue
    const problem = `${game}: no ${name} found upstream`
    if (!force || NEEDED.includes(name)) throw new Error(problem)
    console.warn(`WARNING: ${problem}`)
  }
}

function parseJson(body, url) {
  try {
    return JSON.parse(body.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new Error(`${url} is not valid JSON: ${error.message}`)
  }
}

const isStat = (stat) => typeof stat?.id === 'string' && typeof stat.text === 'string'
/** The stats in the site's answer. It has the options of a stat inside its entry, and nothing here needs those. */
function readSiteStats(body, url) {
  const groups = parseJson(body, url)?.result
  // A group without its stats would lose them all, so the whole answer counts as none
  const isWhole =
    Array.isArray(groups) && groups.every((group) => Array.isArray(group?.entries) && group.entries.length)
  const stats = isWhole ? groups.flatMap(({ entries }) => entries) : []
  if (!stats.length || !stats.every(isStat)) throw new Error(`${url} has no list of stats`)
  return stats.map(({ id, text }) => ({ id, text }))
}

/** Sidekick's copy of the site's list. Empty when there is none: a stat that is missing in our list shows on every item. */
async function loadStatsCopy(game, get) {
  const url = sidekickUrl(game, 'trade-stats')
  try {
    const copy = parseJson(await get(url), url)
    if (Array.isArray(copy)) return copy
    throw new Error(`${url} has no list of stats`)
  } catch (error) {
    console.warn(
      `WARNING: ${game}: no copy of the stat list from Sidekick, so newer stats are missing. ${error.message}`,
    )
    return []
  }
}

/**
 * Every stat of the trade site, as `{id, text}`. The extension shows a stat that the data file doesn't know on every
 * item, so the list has to be the site's own. The site may refuse a build server: then `last`, the list of the build
 * before, has to do, with what Sidekick's copy has on top. The copy can be weeks behind, so it is never enough by itself.
 * Only the site can take a stat away.
 */
export async function loadSiteStats(game, get, last = []) {
  const url = SITE_STATS[game]
  try {
    // A refusal is an answer: asking again changes nothing, and there is a last list
    return readSiteStats(await get(url, { takesRefusal: true }), url)
  } catch (error) {
    if (!last.length) throw new Error(`${game}: no stat list from the trade site, and no last one. ${error.message}`)
    console.warn(
      `WARNING: ${game}: no stat list from the trade site, so the last one and Sidekick's copy are used. ${error.message}`,
    )
  }
  const copy = await loadStatsCopy(game, get)
  const known = new Set(last.map(({ id }) => bareSiteId(id)))
  const added = copy.filter((stat) => isStat(stat) && !known.has(bareSiteId(stat.id)))
  return [...last, ...added.map(({ id, text }) => ({ id, text }))]
}

const byId = (list, id) => (Array.isArray(list) ? list.find((entry) => entry?.id === id) : undefined)
function readCategories(body, url) {
  const options = byId(byId(parseJson(body, url), 'type_filters')?.filters, 'category')?.options
  // The option with an empty id is "Any"
  const categories = (Array.isArray(options) ? options : []).filter((option) => option?.id)
  if (!categories.length || !categories.every(isStat)) throw new Error(`${url} has no list of categories`)
  return categories.map(({ id, text }) => ({ id, text }))
}

/**
 * The item categories of the trade site, as `{id, text}`. Only Sidekick has them, and its file has changed its form before.
 * Then `last`, the `categories` of the last published file, has to do: the site hardly ever gets a new one.
 */
export async function loadCategories(game, get, last) {
  const url = sidekickUrl(game, 'trade-filters')
  try {
    return readCategories(await get(url), url)
  } catch (error) {
    const saved = Object.entries(last ?? {}).map(([id, category]) => ({ id, text: category?.label }))
    if (!saved.length || !saved.every(isStat)) {
      throw new Error(`${game}: no categories from Sidekick, and no last ones. ${error.message}`)
    }
    console.warn(`WARNING: ${game}: no categories from Sidekick, so the last ones are used. ${error.message}`)
    return saved
  }
}

/**
 * Downloads and reads every source of a game, each as it is upstream.
 *
 * @param {'poe1' | 'poe2'} game
 * @param {{cacheDir?: string, lastSiteStats?: {id: string, text: string}[], lastCategories?: object, force?: boolean}} [options]
 *   cacheDir keeps downloads for local runs. See loadSiteStats for lastSiteStats, and loadCategories for lastCategories.
 *   force goes on without a source that is gone for good, when the build can.
 */
export async function fetchSources(game, { cacheDir, lastSiteStats, lastCategories, force = false } = {}) {
  const get = createDownloader(cacheDir)
  /** What `load` gives, or `empty` when that source is gone and force is on. A host with a problem today is not gone. */
  const optional = async (name, load, empty) => {
    try {
      return await load()
    } catch (error) {
      const problem = `${game}: no ${name} from upstream. ${error.message}`
      if (error.isTemporary) throw new Error(problem)
      if (!force) throw new Error(`${problem}. --force goes on without it`)
      console.warn(`WARNING: ${problem}`)
      return empty
    }
  }
  const getJson = async (url) => parseJson(await get(url), url)
  const repoe = (file) => getJson(`${REPOE[game]}${file}.min.json`)
  const onlyIn = (of, name, load, empty) => (game === of ? optional(name, load, empty) : empty)
  const loadCrafts = async (file) => parseCrafts(await pobFile(`src/Data/${file}.lua`))

  const loadTranslations = async () => {
    const listing = await get(`${REPOE[game]}stat_translations/`)
    const files = [...listing.matchAll(/href="(?:\.\/)?([\w.-]+)\.min\.json"/g)].map((m) => `stat_translations/${m[1]}`)
    if (!files.length) throw new Error(`${game}: no stat translation files listed upstream`)
    if (game === 'poe1') files.push('stat_translations')
    return (await Promise.all(files.map(repoe))).flat()
  }

  const pob = `PathOfBuildingCommunity/${POB_REPOS[game]}`
  const pobFile = (file) => get(`https://raw.githubusercontent.com/${pob}/dev/${file}`)
  const pobList = async (dir, pattern) => {
    const url = `https://api.github.com/repos/${pob}/contents/${dir}?ref=dev`
    const entries = await getJson(url)
    if (!Array.isArray(entries)) throw new Error(`${url} has no list of files`)
    return entries.map((e) => e.name).filter((name) => pattern.test(name))
  }

  const loadUniqueFiles = async () => {
    const names = await pobList('src/Export/Uniques', /^(?!ModTextMap\.)\w+\.lua$/)
    return Promise.all(names.map((name) => pobFile(`src/Export/Uniques/${name}`)))
  }

  const loadPobMods = async () => {
    const names = await pobList('src/Data', /^Mod\w*\.lua$/)
    const files = names.map((name) => `src/Data/${name}`)
    const bodies = await Promise.all(files.map(pobFile))
    // PoE2 has no Foulborn map
    const foulborn = parseStringLists(bodies[files.indexOf('src/Data/ModFoulbornMap.lua')] ?? '')
    return { modHashes: bodies.flatMap((body) => [...parseModHashes(body)]), foulborn }
  }
  const loadAuraMods = async () => [...parseModHashes(await pobFile('src/Data/Uniques/Special/WatchersEye.lua'))]

  const [
    mods,
    baseItems,
    translations,
    essences,
    emotions,
    bench,
    clusterJewels,
    augments,
    siteStats,
    categories,
    uniqueFiles,
    pobMods,
    auraMods,
  ] = await Promise.all([
    repoe('mods'),
    repoe('base_items'),
    loadTranslations(),
    // RePoE has no PoE2 essences. Both games' essences have `mods`, by item class.
    game === 'poe1'
      ? optional('essences', () => repoe('essences'), {})
      : optional('essences', () => loadCrafts('Essence'), []),
    onlyIn('poe2', 'emotions', () => loadCrafts('LiquidEmotions'), []),
    onlyIn('poe1', 'bench', () => repoe('crafting_bench_options'), []),
    onlyIn('poe1', 'clusterJewels', () => repoe('cluster_jewels'), {}),
    onlyIn('poe2', 'augments', () => repoe('augments'), {}),
    loadSiteStats(game, get, lastSiteStats),
    loadCategories(game, get, lastCategories),
    optional('uniques', loadUniqueFiles, []),
    optional('modHashes', loadPobMods, { modHashes: [], foulborn: new Map() }),
    onlyIn('poe1', "mods of Watcher's Eye", loadAuraMods, []),
  ])

  const { foulborn } = pobMods
  const modHashes = new Map([...pobMods.modHashes, ...auraMods])
  const special = game === 'poe1' ? auraUniques(auraMods.map(([id]) => id)) : []
  const crafts = { essences, emotions, bench, clusterJewels, augments }
  return {
    game,
    mods,
    baseItems,
    translations,
    ...crafts,
    siteStats,
    categories,
    modHashes,
    foulborn,
    uniques: uniqueFiles.flatMap(parseUniques),
    // For the rolls only, so nothing else stops over them
    currentUniques: uniqueFiles.flatMap(parseCurrentUniques),
    special,
  }
}

/**
 * Makes what the build works with: the sources without the entries that can't be read, with the bases of the uniques and the
 * files that are kept in git. See assertNotEmpty for `force`.
 */
export function joinSources(all, options) {
  const { sources: readable, warnings } = leaveOutMisfits(all)
  for (const warning of warnings) console.warn(`WARNING: ${warning}`)
  const { special, uniques, ...fetched } = readable
  const { game, mods, baseItems } = fetched
  assertUpstreamSane(game, mods)
  const resolveBases = createBaseResolver(Object.values(baseItems).map((item) => item.name))
  const sources = {
    ...fetched,
    slots: loadSlots(game),
    cultivated: loadCultivated(game),
    checked: loadChecked(game),
    // Frozen: the build only reads it
    snapshot: loadSnapshot(game),
    uniques: uniques.map(resolveBases),
  }
  assertNotEmpty(game, sources, options)
  return { ...sources, uniques: [...sources.uniques, ...special, ...generatedUniques(game)] }
}

/** Both steps, for the scripts that aren't the build. */
export const loadSources = async (game, options) => joinSources(await fetchSources(game, options), options)
