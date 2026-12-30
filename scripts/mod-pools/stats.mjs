// Joins game mods to trade site stats. A "tail" is a stat id without its section.

import tierData from '../build-tier-data.js'

const { stripMarkup } = tierData

/** Sidekick numbers repeated ids: pseudo.x#1, pseudo.x#2. The site itself has pseudo.x once, with the options in it. */
export const bareSiteId = (id) => id.replace(/#\d+$/, '')

const tailOf = (id) => id.slice(id.indexOf('.') + 1)

/** Match key for a stat line: no markup, numbers, signs, "(Local)" or "(Global)". */
export function textKey(text) {
  return stripMarkup(text)
    .toLowerCase()
    .replace(/\(-?[\d.]+--?[\d.]+\)/g, '#')
    .replace(/\d+(?:[.,]\d+)*/g, '#')
    .replace(/[+-]#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ \((local|global)\)$/, '')
}

// The site lists many stats in one wording only: "reduced Mana Cost" is a negative "increased Mana Cost"
const OPPOSITE = {
  increased: 'reduced',
  reduced: 'increased',
  more: 'less',
  less: 'more',
  faster: 'slower',
  slower: 'faster',
}
export const flipped = (key) => key.replace(/\b(increased|reduced|more|less|faster|slower)\b/g, (word) => OPPOSITE[word])

// RePoE gives these eldritch implicits the plain wording. The site has a stat of its own for each.
const PRESENCE = {
  local_influence_mod_requires_unique_monster_presence: 'While a Unique Enemy is in your Presence, ',
  local_influence_mod_requires_celestial_boss_presence: 'While a Pinnacle Atlas Boss is in your Presence, ',
}

// RePoE also leaves this out of the text of a radius jewel mod, so only the hash has the right stat
const IN_RADIUS = /^(Small|Notable) Passive Skills in Radius also grant /

function addTo(map, key, value) {
  if (!map.has(key)) map.set(key, new Set())
  map.get(key).add(value)
}

export function createStatIndex({ mods, translations, modHashes, siteStats }) {
  const texts = new Map() // site id -> text
  const tails = new Set()
  const bySection = new Map() // "section.tail" -> site ids
  const byText = new Map() // text key -> tails
  const tailTexts = new Map() // tail -> its texts
  const multiLine = new Map() // tail -> text key of each of its lines
  for (const { id: listedId, text } of siteStats) {
    const id = bareSiteId(listedId)
    const tail = tailOf(id)
    if (!texts.has(id)) texts.set(id, text)
    // An option id (stat_5|2) is also found under its stat (stat_5)
    for (const key of new Set([id, id.replace(/\|\d+$/, '')])) {
      tails.add(tailOf(key))
      addTo(bySection, key, id)
    }
    addTo(byText, textKey(text), tail)
    addTo(tailTexts, tail, text)
    if (text.includes('\n')) multiLine.set(tail, text.split('\n').map(textKey))
  }

  // An option stat has none under its plain tail
  const textsOf = (tail) => [...(tailTexts.get(tail) ?? [])]

  // "+# to Armour" is one stat on the armour itself, "(Local)", and another on a ring. The texts are alike, and RePoE's
  // PoE2 translations and Path of Building's hashes can have the wrong one. The id of the game stat says which it is.
  const twins = new Map() // tail -> its twins
  const locals = new Set([...tails].filter((tail) => textsOf(tail).some((text) => /\(Local\)$/.test(text))))
  const isLocal = (tail) => locals.has(tail)
  for (const alike of byText.values()) {
    for (const tail of alike) for (const other of alike) if (isLocal(tail) !== isLocal(other)) addTo(twins, tail, other)
  }

  const linked = new Map() // game stat id -> tails, as RePoE has them
  for (const { ids = [], trade_stats: tradeStats = [] } of translations) {
    for (const statId of ids) for (const { id } of tradeStats) addTo(linked, statId, tailOf(id))
  }
  // Critical Strike Chance and Physical Damage are the other way round: the global stat says "Global" and the local one
  // says nothing. Heist gear has the global one in the local one's wording.
  for (const [statId, found] of linked) {
    const ownLocals = linked.get(`local_${statId}`)
    if (!ownLocals) continue
    for (const tail of found) {
      for (const key of textsOf(tail).map(textKey)) {
        if (!key.includes('global ')) continue
        for (const local of byText.get(key.replace('global ', '')) ?? []) {
          if (!ownLocals.has(local)) continue
          locals.add(local)
          addTo(twins, tail, local)
          addTo(twins, local, tail)
        }
      }
    }
  }
  const meantBy = (statId, tail) => (isLocal(tail) === /^local_/.test(statId) ? [tail] : (twins.get(tail) ?? [tail]))

  const byStat = new Map() // game stat id -> tails
  for (const [statId, found] of linked) {
    for (const linkedTail of found) for (const tail of meantBy(statId, linkedTail)) addTo(byStat, statId, tail)
  }

  const forStats = (statIds) =>
    new Set(statIds.flatMap((id) => [...(byStat.get(id) ?? [])]).filter((tail) => tails.has(tail)))

  const forText = (text) => {
    const key = textKey(text)
    return new Set(byText.get(key) ?? byText.get(flipped(key)))
  }

  // Also finds stats written over several lines, when `lines` has all of them in any order
  const forLines = (lines) => {
    const found = new Set(lines.flatMap((line) => [...forText(line)]))
    const keys = new Set(lines.flatMap((line) => line.split('\n')).map(textKey))
    for (const [tail, parts] of multiLine) if (parts.every((part) => keys.has(part))) found.add(tail)
    return found
  }

  const onlyMeant = (own, found) =>
    new Set([...found].filter((tail) => own.has(tail) || ![...(twins.get(tail) ?? [])].some((twin) => own.has(twin))))

  const isBareNumber = (tail) => textsOf(tail).some((text) => textKey(text) === '#')

  // One game stat can be several site stats: "chance to Freeze" on gear and "Monsters' Hits have chance to Freeze" on
  // maps. The mod's own wording, either way round, or its Path of Building hash says which. Without a sign, keep all but
  // the bare numbers: RePoE gives those of a fishing rod to every game stat without words.
  const forMod = (modId) => {
    const mod = mods[modId]
    const lines = mod?.text?.split('\n') ?? []
    const presence = mod?.stats?.map(({ id }) => PRESENCE[id]).find(Boolean)
    if (presence) {
      const siteTexts = [...forStats(mod.stats.map(({ id }) => id))].flatMap(textsOf)
      return forLines([...lines, ...siteTexts].map((text) => presence + text))
    }
    const hashed = (modHashes.get(modId) ?? []).map((hash) => `stat_${hash}`).filter((tail) => tails.has(tail))
    if (hashed.flatMap(textsOf).some((text) => IN_RADIUS.test(text))) return new Set(hashed)
    const reversed = lines.flatMap((line) => [...(byText.get(flipped(textKey(line))) ?? [])])
    const known = new Set([...hashed, ...forLines(lines), ...reversed])
    const joined = (mod?.stats ?? []).flatMap(({ id }) => {
      const candidates = [...forStats([id])]
      const worded = candidates.filter((tail) => [tail, ...(twins.get(tail) ?? [])].some((alike) => known.has(alike)))
      return worded.length ? worded : candidates.filter((tail) => !isBareNumber(tail))
    })
    const statIds = (mod?.stats ?? []).map(({ id }) => id)
    const found = [...joined, ...hashed]
    // RePoE has no translation for some stats, "Supported by Level # More Duration" for one, but the mod has the line.
    // Option stats have no text to tell which lines are left.
    const read = new Set(found.flatMap(textsOf).flatMap((text) => text.split('\n').map(textKey)))
    if (!found.length || (read.size && statIds.some((id) => !byStat.has(id)))) {
      const unread = lines.filter((line) => ![textKey(line), flipped(textKey(line))].some((key) => read.has(key)))
      found.push(...forLines(unread))
    }
    return onlyMeant(forStats(statIds), found)
  }

  return {
    forMod,
    forStats,
    forText,
    forLines,
    inSection: (section, tail) => [...(bySection.get(`${section}.${tail}`) ?? [])],
    text: (siteId) => texts.get(siteId),
    ids: [...texts.keys()],
  }
}
