// The rule: which trade site stat ids can a base, or a unique, have.

import { categoryLeaves, leafCategory } from './categories.mjs'
import {
  ANOINTABLE,
  OPEN_UNIQUES,
  PLAIN_UNIQUES,
  SECOND_IDS,
  SOCKETS_AS,
  SOCKETS_AS_CLASS,
  TEXT_ALIASES,
  UNIQUE_POOLS,
  UNIQUE_TEXTS,
} from './curated.mjs'
import { placedMods, siteIds } from './placed.mjs'
import { placementsOn, textRuleIds } from './placements.mjs'
import { pseudoIds } from './pseudos.mjs'
import { gemNames, skillIds } from './skills.mjs'
import { canSpawn, itemTags, plain, warmed } from './tags.mjs'

export { canSpawn, categoryLeaves, itemTags, leafCategory }

// What a unique shares with its base. Prefixes, suffixes and crafts stay with the base.
const UNIQUE_KINDS = new Set(['implicit', 'enchant', 'rune', 'skill'])

// Skill lines are texts too: "Grants Skill: Level 20 Fireball"
const UNIQUE_SECTIONS = ['explicit', 'implicit', 'skill']
const IMPLICIT_SECTIONS = UNIQUE_SECTIONS.filter((section) => section !== 'explicit')
/** Where the site lists a line of a unique. A mod that is a unique's own by its id stays in all: the source may miscount. */
const sectionsOf = (line, { implicits = [] }) =>
  implicits.includes(line) && !/Unique/.test(line) ? IMPLICIT_SECTIONS : UNIQUE_SECTIONS

const complete = (ids, base, { game }, index, options) =>
  new Set([
    ...ids,
    ...[...ids].map((id) => SECOND_IDS[id]).filter((id) => index.text(id) !== undefined),
    ...pseudoIds(game, base, ids, index, options),
  ])

/** Site ids that can be on a normal, magic or rare item of this base. */
export function rollableIds(base, sources, index) {
  // Before complete: a stat that only uniques have must not bring its pseudo stats either
  const pairs = placementsOn(base, sources, index).filter(([kind]) => kind !== 'unique')
  return complete(new Set(pairs.map(([, id]) => id)), base, sources, index)
}

/** Site ids that only the uniques of this base have, though no unique in the data may have them. */
export function onlyUniqueIds(base, sources, index) {
  const pairs = placementsOn(base, sources, index).filter(([kind]) => kind === 'unique')
  // Else complete would add the pseudo stats of the category to every base
  if (!pairs.length) return new Set()
  return complete(new Set(pairs.map(([, id]) => id)), base, sources, index, { unique: true })
}

const withAlias = (line) => {
  const alias = TEXT_ALIASES.find(([pattern]) => pattern.test(line))
  return alias ? [line, line.replace(...alias)] : [line]
}

const joined = (text) => plain(text).replace(/\s+/g, ' ')
/** The Foulborn mods of the game by their text. */
const foulbornMods = warmed(
  ({ mods }) =>
    new Map(Object.keys(mods).flatMap((id) => (/^MutatedUnique/.test(id) ? [[joined(mods[id].text ?? ''), id]] : []))),
)

/** The mods that a unique has in the data, as [mod id, the site ids it gives the unique] pairs. */
export function modsOfUnique(unique, sources, index) {
  const { name, lines } = unique
  const { game, mods, foulborn, cultivated } = sources
  const inSections = (modIds, sections) => modIds.map((id) => [id, siteIds(id, sections, sources, index)])
  const mutated = (foulborn.get(name) ?? []).flatMap((line) => foulbornMods(sources).get(joined(line)) ?? [])
  const own = [...lines.filter((line) => mods[line]), ...mutated].map((id) => {
    const { domain, grants_skill_gems: gems } = mods[id]
    const sections = [...sectionsOf(id, unique), ...(domain === 'desecrated' ? ['desecrated'] : [])]
    return [id, [...siteIds(id, sections, sources, index), ...skillIds(gemNames(gems, sources), index)]]
  })
  const pool = UNIQUE_POOLS[game][name]
  const poolIds = pool ? Object.keys(mods).filter((id) => pool.mods.test(id)) : []
  return [...own, ...inSections(cultivated[name] ?? [], ['explicit']), ...inSections(poolIds, pool?.sections)]
}

/** Site ids of a unique's own mods. */
function ownIds(unique, sources, index) {
  const { name, lines } = unique
  const { game, mods, foulborn } = sources
  const texts = [...lines.filter((line) => !mods[line]), ...(foulborn.get(name) ?? [])]
  // By their sections: lines next to each other can be one stat
  const bySections = Map.groupBy(texts, (line) => sectionsOf(line, unique))
  const idsOfTexts = [...bySections].flatMap(([sections, some]) =>
    [...index.forLines(some.flatMap(withAlias))].flatMap((tail) =>
      sections.flatMap((section) => index.inSection(section, tail)),
    ),
  )
  const ids = [
    ...modsOfUnique(unique, sources, index).flatMap(([, own]) => own),
    ...idsOfTexts,
  ]
  const named = UNIQUE_TEXTS[game][name]
  if (named) ids.push(...index.ids.filter((id) => /^(explicit|enchant|skill)\./.test(id) && named.test(index.text(id))))
  return ids
}

/** Site ids a unique can have on this base. Empty when the data doesn't have its mods. */
export function uniqueIds(unique, base, sources, index) {
  const { game } = sources
  if (OPEN_UNIQUES[game].includes(unique.name)) return new Set()
  const ids = new Set(ownIds(unique, sources, index))
  if (!ids.size && !PLAIN_UNIQUES.includes(unique.name)) return new Set()

  for (const [kind, id] of placementsOn(base, sources, index)) if (UNIQUE_KINDS.has(kind)) ids.add(id)
  if (unique.lines.some((line) => ANOINTABLE.test(line))) {
    for (const id of textRuleIds({ ...base, item_class: 'Amulet' }, sources, index)) ids.add(id)
  }
  for (const line of unique.lines) {
    const slot = SOCKETS_AS.exec(line)?.[1]
    if (!slot) continue
    const itemClass = SOCKETS_AS_CLASS[slot] ?? slot
    const runes = placedMods(sources, index).filter(
      ({ kind, fits }) => kind === 'rune' && fits({ item_class: itemClass }),
    )
    for (const id of runes.flatMap((rune) => rune.ids)) ids.add(id)
  }
  return complete(ids, base, sources, index, { unique: true })
}
