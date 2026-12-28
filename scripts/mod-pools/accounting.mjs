// Says why no item has a stat of the site. A stat without a reason stays visible everywhere, so a reason has to be true.

import {
  CLOSED_SECTIONS,
  CRAFTED,
  GONE_DOMAINS,
  NOT_ITEMS,
  OTHER_THINGS,
  OWN_SECTION,
  RETIRED_SECTIONS,
  RETIRED_TEXTS,
  TYPE,
  VESTIGIAL,
} from './curated.mjs'
import { modPlace, siteIds } from './placed.mjs'
import { createIsRetired, oneBaseOf, placedOn } from './skipped.mjs'
import { isNewMod, isNewStat } from './snapshot.mjs'
import { warmed } from './tags.mjs'

const ELSEWHERE = { reason: 'legacy', why: 'Every mod with it goes in another section today' }

const sectionOf = (id) => id.slice(0, id.indexOf('.'))

/** Site id -> the mods of items that carry it, without those of oneBaseOf. Of an option stat, only the option that the mod names. */
export const carriersOf = warmed((sources, index) => {
  const sections = [...new Set(index.ids.map(sectionOf))]
  const carriers = new Map()
  for (const [modId, { domain }] of Object.entries(sources.mods)) {
    if (NOT_ITEMS[sources.game].includes(domain) && !isNewMod(sources, modId)) continue
    if (oneBaseOf(sources.game, modId)) continue
    for (const id of siteIds(modId, sections, sources, index)) {
      if (!carriers.has(id)) carriers.set(id, [])
      carriers.get(id).push(modId)
    }
  }
  return carriers
})

/**
 * Explains the ids that are on no base or unique: `Map(id -> {reason, why})`. `reason` is `retired-section`, `legacy`
 * (nothing current makes it) or `other-thing` (it belongs to something that isn't in the item search). An id that can't
 * be explained isn't in the map.
 */
export function explainMissing(missing, sources, index) {
  const { game, mods } = sources
  const isRetired = createIsRetired(sources, index)
  const placed = placedOn(sources, index)
  const carriers = carriersOf(sources, index)
  const ownOfUniques = new Set(sources.uniques.flatMap(({ lines }) => lines))

  /** The mods of the Crucible and Scourge leagues have a section of their own, and say nothing of the others. */
  const hasOwnSection = (modId) => OWN_SECTION.test(mods[modId].generation_type)

  const goneWith = (modId) => (isNewMod(sources, modId) ? undefined : GONE_DOMAINS[game][mods[modId].domain])

  /** False when this kind of mod is never listed in this section, so that it says nothing of the stat there. */
  const canList = (section, modId) => {
    const { domain, generation_type: type } = mods[modId]
    if (goneWith(modId)) return true
    if (domain === 'crafted') return CRAFTED.includes(section)
    const closed = CLOSED_SECTIONS[game][section]
    if (closed) return closed.takes(mods[modId]) && !ownOfUniques.has(modId)
    if (placed.sections.has(modId)) return placed.sections.get(modId).has(section)
    // A unique's own mods are its explicits and implicits
    if (type === TYPE.unique && (placed.modIds.has(modId) || /Unique/.test(modId))) {
      return ['explicit', 'implicit'].includes(section)
    }
    const place = modPlace(game, modId, mods[modId])
    return !place || place.sections.includes(section)
  }
  const reasonOf = (modId) => {
    const gone = goneWith(modId)
    if (gone) return { reason: 'other-thing', why: gone }
    const other = OTHER_THINGS[game].find(({ mods: pattern }) => pattern?.test(modId))
    if (other) return { reason: 'other-thing', why: other.why }
    return isRetired(modId) ? { reason: 'legacy', why: 'retired mods' } : null
  }

  // A vestigial implicit is the copy of a unique's explicit, and says nothing of that
  const goesElsewhere = (modId) => placed.sections.has(modId) && !VESTIGIAL.test(modId)

  // The reasons are from before it was there
  const isNew = (id) =>
    isNewStat(sources, id) ||
    (carriers.get(id) ?? []).some((modId) => isNewMod(sources, modId) && !placed.modIds.has(modId))

  const isMissing = new Set(missing)
  const explain = (id) => {
    if (isNew(id)) return null
    const section = sectionOf(id)
    if (RETIRED_SECTIONS.includes(section)) return { reason: 'retired-section', why: section }
    const named = (list) =>
      list.find(({ text, sections }) => text?.test(index.text(id)) && (!sections || sections.includes(section)))
    const closed = CLOSED_SECTIONS[game][section]
    const own = (carriers.get(id) ?? []).filter((modId) => !hasOwnSection(modId))
    if (!own.length) {
      const other = named(OTHER_THINGS[game])
      if (other) return { reason: 'other-thing', why: other.why }
      const retired = named(RETIRED_TEXTS[game])
      if (retired) return { reason: 'legacy', why: retired.why }
      // While nobody knows what has the explicit, that may be an affix, which can be fractured
      if (section === 'fractured') {
        const explicit = id.replace('fractured.', 'explicit.')
        if (index.text(explicit) === undefined || (isMissing.has(explicit) && !explain(explicit))) return null
      }
      return closed ? { reason: 'legacy', why: closed.why } : null
    }
    const all = own.map((modId) => reasonOf(modId) ?? (goesElsewhere(modId) ? ELSEWHERE : null))
    const ofItems = own.filter((modId) => !goneWith(modId))
    // Where items of today share a stat with those that are gone, the site has it for the ones of today
    const listed = (ofItems.length ? ofItems : own).filter((modId) => canList(section, modId)).map(reasonOf)
    if (!listed.length && closed) return { reason: 'legacy', why: closed.why }
    // Mods that this section never lists count only when nothing else has the stat
    const reasons = listed.length ? listed : all
    if (reasons.includes(null)) return null
    return reasons.find(({ reason }) => reason === 'other-thing') ?? reasons[0]
  }

  return new Map(missing.flatMap((id) => [[id, explain(id)]]).filter(([, reason]) => reason))
}
