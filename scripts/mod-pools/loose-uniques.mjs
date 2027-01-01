// The mods of the type "unique" that nothing places, on the kind of item they are for.

import {
  DEFAULT_TAG,
  LOOSE_AREA_CLASSES,
  LOOSE_KINDS,
  LOOSE_UNIQUES,
  MAP_DOMAINS,
  MAP_STATS,
  OPEN_UNIQUES,
  OTHER_THINGS,
  RELICS,
  SLOT_WORDS,
  TYPE,
} from './curated.mjs'
import { notDisproved, siteIds } from './placed.mjs'
import { gemNames, skillIds } from './skills.mjs'
import { createIsRetired, isCorruption, oneBaseOf, placedOn } from './skipped.mjs'
import { isNewMod } from './snapshot.mjs'
import { canSpawn, fitsTabletType, itemTags, warmed } from './tags.mjs'

const SAYS_UNIQUE = /Unique|^Demigod|Threshold/

/** The domain of the items a mod is for. The game keeps some mods of maps and tablets among those of gear. */
export function domainOf(game, id, { domain, stats = [] }) {
  const kind = LOOSE_KINDS[game].find(({ mods }) => mods.test(id))
  if (kind) return kind.domain
  return domain === 'item' && stats.some((stat) => MAP_STATS.test(stat.id)) ? 'area' : domain
}

/**
 * Domain -> its loose mods: `{id, mod, ids, isOfUnique, hasWeights, classes, onlyOn}`. `classes` are what the id names,
 * `onlyOn` is the one base of LOOSE_BASES. The new ones without such a base aren't here: fresh.mjs puts them on more
 * items, and here they would take the stats that addSpares gives to maps.
 */
const looseMods = warmed((sources, index) => {
  const { game, mods, uniques } = sources
  const placed = placedOn(sources, index).modIds
  const isRetired = createIsRetired(sources, index)
  // Mods of a unique that has no data of its own
  const open = new Set(uniques.filter(({ name }) => OPEN_UNIQUES[game].includes(name)).flatMap(({ lines }) => lines))
  const byDomain = new Map()
  for (const [id, mod] of Object.entries(mods)) {
    if (mod.generation_type !== TYPE.unique || isRetired(id)) continue
    const onlyOn = oneBaseOf(game, id)
    if (placed.has(id) ? !open.has(id) : isNewMod(sources, id) && !onlyOn) continue
    if (isCorruption(id) || OTHER_THINGS[game].some((thing) => thing.mods?.test(id))) continue
    const domain = domainOf(game, id, mod)
    const isOfUnique = SAYS_UNIQUE.test(id)
    const sections = ['explicit', 'implicit']
    // Any enchantment a unique of gear has is known
    if (domain !== 'item') sections.push('enchant')
    if (RELICS.domains.includes(domain)) sections.push(RELICS.section)
    // The site repeats the mods of waystones and jewels as desecrated ones
    if (game === 'poe2' && domain !== 'item' && !isOfUnique) sections.push('desecrated')
    const ids = [
      ...notDisproved(id, siteIds(id, sections, sources, index), sources),
      ...skillIds(gemNames(mod.grants_skill_gems, sources), index),
    ]
    const hasWeights = (mod.spawn_weights ?? []).some(({ tag, weight }) => weight > 0 && tag !== DEFAULT_TAG)
    const classes = SLOT_WORDS.find(([pattern]) => pattern.test(id))?.[1] ?? []
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), { id, mod, ids, isOfUnique, hasWeights, classes, onlyOn }])
  }
  return byDomain
})

/**
 * What a tablet can have of its loose mods. An implicit says the type by its stat: some uniques have one whose id doesn't
 * name it.
 */
function ofTabletType(loose, base, sources, index) {
  const own = new Set((base.implicits ?? []).flatMap((id) => siteIds(id, ['implicit'], sources, index)))
  return loose
    .filter(({ id }) => fitsTabletType(id, base, sources))
    .map((entry) => ({ ...entry, ids: entry.ids.filter((id) => !id.startsWith('implicit.') || own.has(id)) }))
}

const idsOf = (loose) => new Set(loose.flatMap(({ ids }) => ids))

/**
 * Site ids for a base, of loose mods of its kind.
 * - `rollable`: their weights name a tag of the base.
 * - `ofUniques`: they are on some unique we don't know. Not for gear, where that says too little.
 * - `spare`: the same two for the mods that say less, for a stat that nothing else has. Maps have all of those. Other
 *   items have the ones whose ids name them.
 * - `ofBase`: those of LOOSE_BASES for this base. They are in none of the others.
 */
export function looseUniqueIds(base, sources, index) {
  const fits =
    LOOSE_UNIQUES[sources.game].includes(base.domain) &&
    (base.domain !== 'area' || LOOSE_AREA_CLASSES.includes(base.item_class))
  const ofDomain = fits ? (looseMods(sources, index).get(base.domain) ?? []) : []
  const anyBase = ofDomain.filter(({ onlyOn }) => !onlyOn)
  const loose = base.domain === 'tablet' ? ofTabletType(anyBase, base, sources, index) : anyBase
  const isGear = base.domain === 'item'
  const tags = itemTags(base, sources)
  const weightsFit = ({ mod, hasWeights }) => hasWeights && canSpawn(mod, tags)
  const spare = loose.filter((entry) => MAP_DOMAINS.includes(base.domain) || entry.classes.includes(base.item_class))
  return {
    rollable: idsOf(loose.filter((entry) => !entry.isOfUnique && weightsFit(entry))),
    ofUniques: idsOf(loose.filter(({ isOfUnique }) => isOfUnique && !isGear)),
    spare: {
      rollable: idsOf(spare.filter((entry) => !entry.isOfUnique && !weightsFit(entry))),
      ofUniques: idsOf(spare.filter(({ isOfUnique }) => isOfUnique && isGear)),
    },
    ofBase: idsOf(ofDomain.filter(({ onlyOn }) => onlyOn === base.name)),
  }
}
