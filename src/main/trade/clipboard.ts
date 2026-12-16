import { getItemClasses } from '@shared/data/items/item-classes'
import { MERCENARY_WARRANT_BASE_TYPE } from '@shared/data/trade/mercenary-warrants'
import { vaalGemType } from '@shared/data/trade/vaal-gems'
import { endgameAreaLevel, SKILL_GEM_CLASSES } from '@shared/poe-item'
import type { AdvancedMod, ItemRarity, MercenarySkill, PoeItem } from '@shared/types'
import { getPoeVersion } from '../game-state'

// Both base-name and class-size lookups seed lazily from the active game's
// class sheet -- getPoeVersion() isn't reliable at module load (game-state
// hasn't been set yet), so we resolve on first access. registerFilterBaseTypes()
// then adds filter-discovered bases on top.
let _staticBaseTypes: Set<string> | null = null
let _filterBaseTypes = new Set<string>()

function getStaticBaseTypes(): Set<string> {
  if (_staticBaseTypes === null) {
    _staticBaseTypes = new Set(
      Object.values(getItemClasses(getPoeVersion())).flatMap((c) => c.bases.map((b) => b.name)),
    )
  }
  return _staticBaseTypes
}

function getKnownBaseTypes(): Set<string> {
  return new Set([...getStaticBaseTypes(), ..._filterBaseTypes])
}

let _itemSizes: Record<string, [number, number]> | null = null
function getItemSizes(): Record<string, [number, number]> {
  if (_itemSizes === null) {
    _itemSizes = Object.fromEntries(Object.entries(getItemClasses(getPoeVersion())).map(([k, v]) => [k, v.size]))
  }
  return _itemSizes
}

/** Drop the per-version base-type and item-size caches so the next access
 *  rebuilds from the now-current game's class sheet. Needed only by the
 *  in-process game switch (experimental multi-window); a relaunch switch
 *  rebuilds them from scratch in the new process. */
export function invalidateClipboardCaches(): void {
  _staticBaseTypes = null
  _itemSizes = null
}

/** Add base types extracted from the loaded filter */
export function registerFilterBaseTypes(baseTypes: string[]): void {
  _filterBaseTypes = new Set(baseTypes)
}

export function clearFilterBaseTypes(): void {
  _filterBaseTypes = new Set()
}

export function __hasKnownBaseTypeForTest(baseType: string): boolean {
  return getKnownBaseTypes().has(baseType)
}

/** Try to find a known base type within a magic item name */
function findBaseInName(name: string, candidates: Iterable<string>): string | null {
  const sorted = [...candidates].sort((a, b) => b.length - a.length)
  for (const base of sorted) {
    if (name === base) return base
    const idx = name.indexOf(base)
    if (idx >= 0) {
      const before = name[idx - 1]
      const after = name[idx + base.length]
      if ((!before || before === ' ') && (!after || after === ' ')) return base
    }
  }
  return null
}

/** Strip "Superior" prefix and magic item affixes to get the real base type. */
function cleanBaseType(
  rawBase: string,
  rarity: ItemRarity,
  itemClass?: string,
  affixNames?: { prefix?: string; suffix?: string },
): string {
  // PoE2 prepends "Superior" (quality) or "Exceptional" (extra rune sockets) to
  // a white base's name; neither is part of the actual base type, so peel them off
  // before matching. "Advanced"/"Expert" are NOT stripped -- those are genuinely
  // distinct PoE2 base types.
  const clean = rawBase.replace(/^Superior\s+/i, '').replace(/^Exceptional\s+/i, '')
  if (rarity === 'Magic') {
    // First try bases specific to this item class for the active game (avoids
    // false matches and keeps PoE1/PoE2 base lists from shadowing each other).
    if (itemClass) {
      const classBases = getItemClasses(getPoeVersion())[itemClass]?.bases
      if (classBases?.length) {
        const match = findBaseInName(
          clean,
          classBases.map((b) => b.name),
        )
        if (match) return match
      }
    }
    // Then any base type seen in the loaded filter (covers PoE2 bases the
    // shipped item-classes data doesn't enumerate yet).
    const knownMatch = findBaseInName(clean, getKnownBaseTypes())
    if (knownMatch) return knownMatch
    // Last resort: peel the affix names parsed from the advanced-mod headers
    // ({ Prefix Modifier "Sanguine" }, { Suffix Modifier "of the Troll" }).
    // This is exact (the names come from the clipboard, not a regex guess),
    // so it works for any base even if our static base list is missing it.
    if (affixNames) {
      let stripped = clean
      if (affixNames.prefix) {
        const re = new RegExp(`^${escapeRegex(affixNames.prefix)}\\s+`, 'i')
        stripped = stripped.replace(re, '')
      }
      if (affixNames.suffix) {
        const re = new RegExp(`\\s+${escapeRegex(affixNames.suffix)}$`, 'i')
        stripped = stripped.replace(re, '')
      }
      if (stripped !== clean) return stripped
    }
    return clean
  }
  return clean
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// PoE2's advanced clipboard format tags enchantments under { Enhancement }
// headers and corruption implicits under { Corruption Enhancement } headers
// (optionally followed by a tag), instead of the (enchant) line suffix the
// rest of the parser keys off. The trade API stores both under the enchant.*
// stat family, so the stat lines beneath these headers belong in enchants[].
const ENHANCEMENT_HEADER = /^\{\s*(?:Corruption\s+)?Enhancement\b[^}]*\}$/i

// PoE2 socketed-rune mods carry a trailing " (rune)" tag in both basic and
// advanced clipboard copies (" (added rune)" is an editor-only variant with no
// trade group; routed the same). Captured into runes[] and kept out of explicits.
const RUNE_SUFFIX = /\s*\((?:rune|added rune)\)\s*$/i

// Display-only prefix on a vestigial item's base-type line ("Vestigial Simple Robe").
const VESTIGIAL_PREFIX = /^Vestigial\s+/

// Display-only tier prefix on a 3.30 Viscera name ("Lesser Pocked Leg", "Greater
// Flaming Goat Hoof"). The base is the bare name: that is what the trade type list
// carries (the prefixed form answers "Unknown item base type") and what item
// filters name (BaseType == "Pocked Leg").
const VISCERA_TIER_PREFIX = /^(?:Lesser|Greater)\s+/

// Name prefix on a foulborn unique ("Foulborn Headhunter").
const FOULBORN_PREFIX = /^Foulborn\s+/i

// A mod too long for the item panel wraps mid-sentence, and GGG's wrap point is not
// always before a lowercase word: Kitava's Thirst breaks as "... Spend at least 200
// Life on an" / "Upfront Cost to Use or Trigger a Skill ...". No complete mod line
// ends on one of these function words, so a line that does is always a first half.
const DANGLING_WRAP_TAIL =
  /\b(?:a|an|the|to|of|on|in|at|by|for|with|and|or|from|per|while|when|if|as|is|are|than|that|this|your|their|you)$/i

/** Strip advanced-mod roll-range notation ("41(39-42)%" -> "41%"), variant
 *  alternatives ("Bladefall(Fireball-Divine Blast)" -> "Bladefall"), and the
 *  trailing "Unscalable Value" suffix from a single advanced-mod stat line. */
function cleanAdvancedModLine(line: string): string {
  return line
    .replace(/(-?\d+(?:\.\d+)?)\([-+]?\d+(?:\.\d+)?(?:-[-+]?\d+(?:\.\d+)?)?\)/g, '$1')
    .replace(/([a-zA-Z]\w*)\s*\([^)]*\)/g, '$1')
    .replace(/\s*[—–-]+\s*Unscalable Value$/i, '')
    .trim()
}

/** Cheap scan for the prefix/suffix names in advanced-mod headers, e.g.
 *   { Prefix Modifier "Sanguine" (Tier: 11) -- Life }
 *   { Suffix Modifier "of the Troll" (Tier: 6) -- Life }
 *  Returns only the FIRST of each so cleanBaseType has something to peel off
 *  the raw "Sanguine Layered Vest of the Troll" when the static base lists
 *  don't recognize the base. Magic items only ever have one prefix and one
 *  suffix so first-match is correct. */
function scanMagicAffixNames(text: string): { prefix?: string; suffix?: string } {
  const result: { prefix?: string; suffix?: string } = {}
  const headerPattern = /^\{\s*(?:[A-Z][a-z]+\s+)?(Prefix|Suffix)\s+Modifier\s*"([^"]+)"/
  for (const line of text.split('\n')) {
    const m = line.trim().match(headerPattern)
    if (!m) continue
    const kind = m[1].toLowerCase() as 'prefix' | 'suffix'
    if (!result[kind]) result[kind] = m[2]
    if (result.prefix && result.suffix) break
  }
  return result
}

/** PoE1 3.30 prints a zero-width space in front of keyworded effect names
 *  ("Grants Level 15 <U+200B>Blood Offering"). It is invisible, the trade stat
 *  text has none, and `\s` does not cover it, so a line that keeps it matches no
 *  stat. Built from the code point so the source carries no invisible glyph. */
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b)

export function parseItemText(rawText: string): PoeItem | null {
  if (!rawText?.includes('--------')) return null
  const text = rawText.split(ZERO_WIDTH_SPACE).join('')

  const sections = text.split('--------').map((s) => s.trim())
  if (sections.length < 2) return null

  // Unusable items (wrong class/level/attributes) wedge a "You cannot use this
  // item. Its stats will be ignored" line between Rarity and the name/base, which
  // bumps the real name/base into the next section. Drop the warning and merge the
  // Class/Rarity header back onto the name/base block so nameplate parsing lines up.
  if (sections.length >= 3 && sections[0].split('\n').some((l) => l.trim().startsWith('You cannot use this item'))) {
    const headerLines = sections[0]
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('You cannot use this item'))
    sections[1] = [...headerLines, sections[1]].join('\n')
    sections.shift()
  }

  // Section 0: header — Item Class, Rarity, Name, Base Type
  const headerLines = sections[0]
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  const itemClassLine = headerLines.find((l) => l.startsWith('Item Class:'))
  const rarityLine = headerLines.find((l) => l.startsWith('Rarity:'))

  // A gem copied from the PoE2 Skills panel (a socketed meta gem like Cast on
  // Elemental Ailment) prints no Item Class line, only "Rarity: Gem". Infer the
  // class from the tag line so the copy still parses instead of opening blank.
  const inferredGemClass =
    !itemClassLine && rarityLine === 'Rarity: Gem'
      ? (sections[1] ?? '')
          .split('\n')[0]
          .split(',')
          .some((t) => t.trim() === 'Support')
        ? 'Support Gems'
        : 'Skill Gems'
      : null

  if (!itemClassLine && !inferredGemClass) return null

  // Normalize variant class names to canonical forms
  const rawItemClass = inferredGemClass ?? itemClassLine!.replace('Item Class:', '').trim()
  const itemClass = rawItemClass === 'DivinationCard' ? 'Divination Cards' : rawItemClass
  // 3.30 Viscera print no Rarity line at all: the name follows the class line
  // directly. Trade lists them as rarity Normal, so that is what they parse as.
  const rarity = (rarityLine ? rarityLine.replace('Rarity:', '').trim() : 'Normal') as ItemRarity

  // Name and base type follow rarity
  const afterRarity = headerLines.slice(headerLines.indexOf((rarityLine ?? itemClassLine)!) + 1)
  const name = afterRarity[0] ?? ''
  // PoE2 uncut gems inline the gem level in the name: "Uncut Skill Gem (Level 20)".
  // Keep the suffix on `name` (bulk-exchange IDs are per-level, so we need the
  // leveled key to hit the exchange map), but strip it from the derived base
  // type so filter `BaseType` conditions and the sister panel's current-base
  // highlight see the plain "Uncut Skill Gem" the filter lists.
  const nameLevelMatch = name.match(/\s*\(Level (\d+)\)\s*$/)
  const nameGemLevel = nameLevelMatch ? parseInt(nameLevelMatch[1], 10) : 0
  const nameStripped = nameLevelMatch ? name.slice(0, nameLevelMatch.index).trim() : name
  // For Normal/Magic items, name IS the base type; for Rare/Unique, line 2 is base type
  // Unidentified Rare/Unique items only have one line (the base type), no separate name
  const rawBaseType = rarity === 'Rare' || rarity === 'Unique' ? (afterRarity[1] ?? nameStripped) : nameStripped
  // Vestigial items (3.27 Legion) carry the mechanic as a base-type prefix
  // ("Vestigial Simple Robe"); there is no marker line. The real base type has no
  // prefix (the trade API's baseType field drops it), so it is stripped below.
  const vestigial = VESTIGIAL_PREFIX.test(rawBaseType)
  // Strip modifier prefixes -- filters treat these as separate conditions, not part of the base type
  // Keep Blighted/Blight-ravaged for maps and incubators since it's part of the actual base type name
  const keepBlight = itemClass === 'Maps' || itemClass === 'Incubators'
  // For magic blueprints/contracts, extract the base type from the name
  // e.g. "Shocking Blueprint: Bunker of Drought" -> "Blueprint: Bunker"
  const HEIST_LOCATIONS = new Set([
    'Bunker',
    'Records Office',
    'Mansion',
    "Smuggler's Den",
    'Underbelly',
    'Laboratory',
    'Prohibited Library',
    'Repository',
    'Tunnels',
  ])
  const heistBaseType = (() => {
    if (rarity !== 'Magic') return undefined
    if (itemClass !== 'Blueprints' && itemClass !== 'Contracts') return undefined
    const keyword = itemClass === 'Blueprints' ? 'Blueprint' : 'Contract'
    for (const loc of HEIST_LOCATIONS) {
      if (rawBaseType.includes(`${keyword}: ${loc}`)) return `${keyword}: ${loc}`
    }
    return keyword
  })()
  // Pull just the prefix/suffix names from the advanced-mod headers so
  // cleanBaseType can fall back to peeling them off the raw name when the
  // static base list doesn't recognize the base. We do a lightweight regex
  // scan instead of running the full parseAdvancedMods up here.
  const magicAffixNames = rarity === 'Magic' ? scanMagicAffixNames(text) : undefined

  const baseType =
    heistBaseType ??
    cleanBaseType(
      rawBaseType
        .replace(/^Synthesised /, '')
        .replace(VESTIGIAL_PREFIX, '')
        .replace(itemClass === 'Viscera' ? VISCERA_TIER_PREFIX : /(?:)/, '')
        .replace(keepBlight ? /(?:)/ : /^Blighted /i, '')
        .replace(keepBlight ? /(?:)/ : /^Blight-[Rr]avaged /i, ''),
      rarity as ItemRarity,
      itemClass,
      magicAffixNames,
    )

  // Unid items have no name line, so `name` is the prefixed base-type line. trade.ts
  // detects an unid unique via name === baseType, which the prefix would break.
  const cleanName = vestigial && name === rawBaseType ? name.replace(VESTIGIAL_PREFIX, '') : name

  const isGemClass = SKILL_GEM_CLASSES.has(itemClass)
  // A hybrid Vaal gem is named by its non-Vaal half, with the Vaal skill heading a
  // later section. That section is usually "Vaal <name>", but GGG renamed a handful
  // ("Purity of Fire" -> "Vaal Impurity of Fire"), so the Vaal name is looked up
  // rather than built by prefixing (#589).
  const vaalHalfName = isGemClass && rarity === 'Gem' && !name.startsWith('Vaal ') ? vaalGemType(name) : null
  const isVaalGem = vaalHalfName != null && sections.some((s) => s.trim().startsWith(vaalHalfName))

  // Collect all text across sections for parsing
  const allText = sections.join('\n')
  const allLines = allText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  // Extract map/waystone tier from header line like "Map (Tier 12)" or "Waystone (Tier 5)"
  const tierMatch = name.match(/\(Tier (\d+)\)/) ?? baseType.match(/\(Tier (\d+)\)/)
  // Heist job skill requirements: "Requires Engineering (Level 3)" or "(Level 3 (unmet))".
  // A contract prints exactly one; a blueprint prints one per revealed wing job (#591).
  const heistJobs = allLines
    .map((l) => l.match(/^Requires (\w[\w -]*?)\s*\(Level (\d+)/))
    .filter((m): m is RegExpMatchArray => m != null)
    .map((m) => ({ skill: m[1].trim(), level: parseInt(m[2], 10) }))

  // Monster level (maps) or Area Level (heist contracts/blueprints)
  const monsterLevel = extractNum(allLines, 'Monster Level:') ?? extractNum(allLines, 'Area Level:')
  const mapTier = tierMatch ? parseInt(tierMatch[1], 10) : monsterLevel && monsterLevel >= 68 ? monsterLevel - 67 : 0
  const itemLevel = extractNum(allLines, 'Item Level:') ?? 0
  const qualityLine = allLines.find((l) => l.startsWith('Quality'))
  const qualityMatch = qualityLine?.match(/\+(\d+)%/)
  const quality = qualityMatch ? parseInt(qualityMatch[1], 10) : 0
  // Map properties (Item Quantity, Rarity, Pack Size, More X)
  const mapQuantity = extractNum(allLines, 'Item Quantity:')
  const mapRarity = extractNum(allLines, 'Item Rarity:')
  // PoE1 maps label it "Monster Pack Size:", PoE2 waystones just "Pack Size:".
  const mapPackSize = extractNum(allLines, 'Monster Pack Size:') ?? extractNum(allLines, 'Pack Size:')
  // PoE2 waystone-only property lines.
  const mapRevives = extractNum(allLines, 'Revives Available:')
  // Trade key map_bonus in both games: PoE2 waystones print "Waystone Drop
  // Chance:", and PoE1 maps print "Atlas Drops:" since 3.30 moved map-mod
  // quantity there (the "Item Quantity:" line above is then quality alone).
  const mapDropChance = extractNum(allLines, 'Waystone Drop Chance:') ?? extractNum(allLines, 'Atlas Drops:')
  const mapGold = extractNum(allLines, 'Gold Found:')
  // GGG relabeled these waystone properties: "Magic Monsters" -> "Monster Effectiveness",
  // "Rare Monsters" -> "Monster Rarity" (trade keys map_magic_monsters / map_rare_monsters
  // are unchanged). Keep the old labels as a fallback for legacy clipboard text.
  const mapMagicMonsters = extractNum(allLines, 'Monster Effectiveness:') ?? extractNum(allLines, 'Magic Monsters:')
  const mapRareMonsters = extractNum(allLines, 'Monster Rarity:') ?? extractNum(allLines, 'Rare Monsters:')
  const rewardLine = allLines.find((l) => l.startsWith('Reward:'))
  const mapReward = rewardLine
    ? rewardLine
        .replace('Reward:', '')
        .trim()
        .replace(/^Foil\s+/i, '')
    : undefined
  // 3.30 replaced Scarabs with Threads; the line now reads "More Threads:" but trade
  // still indexes it on pseudo_map_more_scarab_drops (#668). Old text kept as fallback.
  const mapMoreScarabs = extractNum(allLines, 'More Threads:') ?? extractNum(allLines, 'More Scarabs:')
  const mapMoreCurrency = extractNum(allLines, 'More Currency:')
  const mapMoreMaps = extractNum(allLines, 'More Maps:')
  const mapMoreDivCards = extractNum(allLines, 'More Divination Cards:')

  // Charts print the zone name as the first line of the property section, above
  // "Area Level:". It is the only line in that section without a "Key: value"
  // shape, which is what makes it identifiable -- Expedition Logbooks put their
  // "Area Level:" line first in the same position, so the colon check is what
  // keeps them apart (the itemClass gate already does, belt and braces).
  const chartZone = (() => {
    if (itemClass !== 'Chart') return undefined
    for (const section of sections.slice(1)) {
      const sectionLines = section
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      if (!sectionLines.some((l) => l.startsWith('Area Level:'))) continue
      const first = sectionLines[0]
      return first && !first.includes(':') ? first : undefined
    }
    return undefined
  })()
  const chartShape = itemClass === 'Chart' ? extractStr(allLines, 'Chart Shape:') : undefined

  // A Scrying Orb is bound to one map area ("Map Area: Dunes"), which is its
  // whole trade identity -- the API indexes each area as a separate type. Gated
  // on the base so an unrelated future item printing the same line can't emit a
  // chip that resolves to nothing.
  const scryingArea = baseType === 'Scrying Orb' ? extractStr(allLines, 'Map Area:') : undefined

  // A Mercenary Warrant sells one mercenary, and the build ("Build: Mysterious
  // Diver", "Infamous" prefix included when it has one) is its trade identity --
  // the API indexes each build as a separate type. The level rides along as
  // misc_filters.ilvl. Gated on the base for the same reason the orb is.
  const isMercenaryWarrant = baseType === MERCENARY_WARRANT_BASE_TYPE
  const mercenaryBuild = isMercenaryWarrant ? extractStr(allLines, 'Build:') : undefined
  const mercenaryLevel = isMercenaryWarrant ? (extractNum(allLines, 'Mercenary Level:') ?? undefined) : undefined
  const mercenarySkills = isMercenaryWarrant ? parseMercenarySkills(sections) : undefined

  const memoryStrands = extractNum(allLines, 'Memory Strands:')

  // Allflame crafting (3.29) stamps a property line -- "Intangibility: 12%" -- on every
  // item it touches, and each craft raises it. It is the chance the NEXT craft collapses
  // to a single outcome, so a low number is what a crafting base sells on. Absent on
  // anything that was never Allflame-crafted, which is why the chip is presence-gated.
  const intangibility = extractNum(allLines, 'Intangibility:')

  // Heist blueprints: "Wings Revealed: 3/4"
  const wingsLine = allLines.find((l) => l.startsWith('Wings Revealed:'))
  const wingsParts = wingsLine?.split(':')[1]?.trim().split('/')
  const wingsRevealed = wingsParts ? parseInt(wingsParts[0], 10) : undefined
  const wingsTotal = wingsParts?.[1] ? parseInt(wingsParts[1], 10) : undefined
  // Heist target: property line "Heist Target: Currency" or enchant/implicit
  // "Heist Targets are always Enchanted Armaments".
  const heistTargetProp = extractStr(allLines, 'Heist Target:')
  const heistTargetsAlways = allLines
    .map((l) => l.match(/^Heist Targets are always (.+)$/i)?.[1]?.trim())
    .find((v): v is string => !!v)
  const heistTarget = heistTargetProp ?? heistTargetsAlways
  // Facetor's Lens: "Stored Experience: 999,627,082" (or "750 000 000" on a
  // space-grouping client -- see parseGroupedInt)
  const storedExpLine = allLines.find((l) => l.startsWith('Stored Experience:'))
  const storedExperience = storedExpLine ? parseGroupedInt(storedExpLine.split(':')[1]) : undefined

  // Equipped PoE2 gems inflate the `Level:` display line with transient bonuses
  // (Global Modifiers, Support links) that vanish when the gem is unsocketed and
  // sold. When breakdown lines are present, reconstruct the persistent level from
  // base gem level + corruption only; fall back to the display `Level:` line
  // (PoE1 gems, PoE2 uncut gems) or the name-embedded level otherwise.
  const gemBreakdownBase = isGemClass
    ? (() => {
        // Matches "20 Levels from Gem (Max)" or "1 Level from Gem"
        const line = allLines.find((l) => /^\d+ Levels? from Gem\b/.test(l))
        if (!line) return null
        const m = line.match(/^(\d+)/)
        return m ? parseInt(m[1], 10) : null
      })()
    : null
  const gemBreakdownCorruption = isGemClass
    ? (() => {
        // Matches "+1 Level from Corruption (augmented)" or "+2 Levels from Corruption"
        const line = allLines.find((l) => /^\+\d+ Levels? from Corruption(?:\s|$)/.test(l))
        if (!line) return 0
        const m = line.match(/^\+(\d+)/)
        return m ? parseInt(m[1], 10) : 0
      })()
    : 0
  const gemLevel =
    gemBreakdownBase !== null
      ? gemBreakdownBase + gemBreakdownCorruption
      : (extractNum(allLines, 'Level:') ?? nameGemLevel)
  const stackSizeLine = allLines.find((l) => l.startsWith('Stack Size:'))
  const stackParts = stackSizeLine?.split(':')[1]?.trim().split('/') ?? []
  // Same grouping-separator trap as Stored Experience: a 5000-stack currency copied
  // from a space-grouping client reads "5 000", which parsed as 5.
  const stackSize = stackParts[0] ? parseGroupedInt(stackParts[0]) : 1
  const maxStackSize = stackParts[1] ? parseGroupedInt(stackParts[1]) : undefined

  // Requirements
  // Defenses (total computed values from the item header)
  const armour = extractNum(allLines, 'Armour:') ?? 0
  const evasion = extractNum(allLines, 'Evasion Rating:') ?? 0
  const energyShield = extractNum(allLines, 'Energy Shield:') ?? 0
  const ward = extractNum(allLines, 'Runic Ward:') ?? extractNum(allLines, 'Ward:') ?? 0
  const block = extractNum(allLines, 'Chance to Block:') ?? 0

  // Weapon damage. Strip thousands-separator commas first so big rolls like
  // "425-1,148" aren't truncated at the comma. PoE writes ", " (with a space)
  // when listing multiple ele ranges, so the global match below still splits
  // them correctly after the commas are gone.
  const physDamageLine = allLines.find((l) => l.startsWith('Physical Damage:'))?.replace(/,/g, '')
  let physDamageMin: number | undefined
  let physDamageMax: number | undefined
  if (physDamageLine) {
    const m = physDamageLine.match(/(\d+)-(\d+)/)
    if (m) {
      physDamageMin = parseInt(m[1], 10)
      physDamageMax = parseInt(m[2], 10)
    }
  }

  // PoE1 lists a single combined "Elemental Damage:" line with comma-separated
  // per-color ranges; PoE2 lists each color on its own line (e.g.
  // "Lightning Damage: 5-89"). Sum the average of every range across both formats
  // so weapon edps/total dps includes all elemental sources.
  let eleDamageAvg: number | undefined
  const eleDamageLines = allLines.filter(
    (l) =>
      l.startsWith('Elemental Damage:') ||
      l.startsWith('Fire Damage:') ||
      l.startsWith('Cold Damage:') ||
      l.startsWith('Lightning Damage:'),
  )
  for (const line of eleDamageLines) {
    for (const m of line.replace(/,/g, '').matchAll(/(\d+)-(\d+)/g)) {
      eleDamageAvg = (eleDamageAvg ?? 0) + (parseInt(m[1], 10) + parseInt(m[2], 10)) / 2
    }
  }

  const chaosDamageLine = allLines.find((l) => l.startsWith('Chaos Damage:'))?.replace(/,/g, '')
  let chaosDamageAvg: number | undefined
  if (chaosDamageLine) {
    const m = chaosDamageLine.match(/(\d+)-(\d+)/)
    if (m) chaosDamageAvg = (parseInt(m[1], 10) + parseInt(m[2], 10)) / 2
  }

  const attacksPerSecond = extractFloat(allLines, 'Attacks per Second:')
  // PoE1 labels this "Critical Strike Chance:"; PoE2 renamed it "Critical Hit
  // Chance:". The two never collide, so try both rather than gating on version.
  const critChance = extractFloat(allLines, 'Critical Strike Chance:') ?? extractFloat(allLines, 'Critical Hit Chance:')

  const reqStr = extractNum(allLines, 'Str:') ?? 0
  const reqDex = extractNum(allLines, 'Dex:') ?? 0
  const reqInt = extractNum(allLines, 'Int:') ?? 0

  // "Requires Level" from the requirements section. Scoped to that section rather
  // than read off allLines because gems print a `Level:` line in their property
  // block *before* the requirements section -- an unscoped extractNum takes the
  // first match and would return the gem level (parsed separately above).
  const reqSection = sections.find((s) => s.includes('Requirements:'))
  const requiredLevel = reqSection
    ? (extractNum(
        reqSection.split('\n').map((l) => l.trim()),
        'Level:',
      ) ?? undefined)
    : undefined

  // Sockets
  const socketLine = allLines.find((l) => l.startsWith('Sockets:'))
  const sockets = socketLine ? socketLine.replace('Sockets:', '').trim() : ''
  const linkedSockets = computeLinkedSockets(sockets)

  // Flags
  const twiceCorrupted = allLines.some((l) => l === 'Twice Corrupted')
  // A twice-corrupted item is also corrupted. PoE2 emits exactly one of these
  // section lines: "Corrupted" or "Twice Corrupted" (mirrors Exiled Exchange 2).
  const corrupted = twiceCorrupted || allLines.some((l) => l === 'Corrupted')
  // PoE2: a Vaal-corrupted unique mod is annotated "{ Vaal Unique Modifier ... }"
  // (mirrors Exiled Exchange 2; there is no item-level marker). allLines are
  // already trimmed, so anchor on the brace-wrapped annotation.
  const hasVaalUniqueMod = allLines.some((l) => /^\{\s*Vaal\s+Unique\s+Modifier\b[^}]*\}$/.test(l))
  const mirrored = allLines.some((l) => l === 'Mirrored')
  // PoE2 Well of Souls sanctification: a standalone "Sanctified" section line,
  // like Corrupted/Mirrored. Exact match -- "Sanctified Staff" is a real PoE2
  // base type, so a prefix/substring test would flag every such staff (#597).
  const sanctified = allLines.some((l) => l === 'Sanctified')
  const synthesised =
    allLines.some((l) => l.startsWith('Synthesis') || l.startsWith('Synthesised')) ||
    rawBaseType.startsWith('Synthesised ')
  const fractured = allLines.some((l) => l.includes('(fractured)') || l === 'Fractured Item')
  const uberBlighted = /^Blight-ravaged /i.test(rawBaseType)
  const blighted =
    uberBlighted || allLines.some((l) => l.toLowerCase().includes('blighted map')) || /^Blighted /i.test(rawBaseType)
  const transfigured = isGemClass && allLines.some((l) => l === 'Transfigured')
  const vaalGem = isGemClass && rarity === 'Gem' && allLines.some((l) => l.startsWith('Souls Per Use:'))
  const scourged = allLines.some((l) => l.includes('Scourge'))
  // Foulborn uniques (3.27) carry the mechanic as a NAME prefix ("Foulborn Headhunter").
  // Unlike the vestigial base-type prefix this is NOT stripped: poe.ninja lists Foulborn
  // variants separately and trade.ts strips it at query time instead.
  const foulborn = FOULBORN_PREFIX.test(name)
  const zanaMemory = allLines.some((l) => l.toLowerCase().includes("originator's memories"))
  const implicitCount = allLines.filter((l) => l.endsWith('(implicit)')).length

  // Identified: unidentified items have an "Unidentified" line. PoE2 unid drops
  // append a tier, e.g. "Unidentified (Tier 4)" -- match both forms and pull the tier.
  const unidLine = allLines.find((l) => l === 'Unidentified' || /^Unidentified \(Tier \d+\)$/.test(l))
  const identified = !unidLine
  const unidTierMatch = unidLine?.match(/\(Tier (\d+)\)/)
  const unidentifiedItemTier = unidTierMatch ? parseInt(unidTierMatch[1], 10) : undefined

  // Influence
  const influence: string[] = []
  const influenceMap: Record<string, string> = {
    'Shaper Item': 'Shaper',
    'Elder Item': 'Elder',
    'Crusader Item': 'Crusader',
    'Redeemer Item': 'Redeemer',
    'Hunter Item': 'Hunter',
    'Warlord Item': 'Warlord',
    'Searing Exarch Item': 'Searing Exarch',
    'Eater of Worlds Item': 'Eater of Worlds',
  }
  for (const [line, inf] of Object.entries(influenceMap)) {
    if (allLines.some((l) => l.startsWith(line))) influence.push(inf)
  }
  // Maps can also indicate influence via implicits like "Map contains Drox's Citadel"
  if (influence.length === 0) {
    const conquerorImplicits: Record<string, string> = {
      drox: 'Warlord',
      veritania: 'Redeemer',
      'al-hezmin': 'Hunter',
      baran: 'Crusader',
    }
    for (const [name, inf] of Object.entries(conquerorImplicits)) {
      if (allLines.some((l) => l.toLowerCase().includes(name))) influence.push(inf)
    }
    if (allLines.some((l) => l.toLowerCase().includes('influenced by the shaper'))) influence.push('Shaper')
    if (allLines.some((l) => l.toLowerCase().includes('influenced by the elder'))) influence.push('Elder')
  }

  // Mods — parse from the "requirements" section onwards
  // Explicits are in the last stat section before "Corrupted"/"Note"/flavour
  const explicits: string[] = []
  const implicits: string[] = []
  const enchants: string[] = []
  const runes: string[] = []
  parseModSections(sections, explicits, implicits, itemClass)

  // Parse logbook factions and bosses from section text
  const logbookFactions: string[] = []
  const logbookBosses: string[] = []
  if (itemClass === 'Expedition Logbooks') {
    const factionNames: Record<string, string> = {
      'Knights of the Sun': 'knights',
      'Black Scythe Mercenaries': 'mercenaries',
      'Order of the Chalice': 'order',
      'Druids of the Broken Circle': 'druids',
    }
    for (const section of sections) {
      const lines = section
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      for (const line of lines) {
        if (factionNames[line]) logbookFactions.push(factionNames[line])
        const bossMatch = line.match(/^Area contains (.+) \(implicit\)$/)
        if (bossMatch && !bossMatch[1].match(/^\d/)) logbookBosses.push(bossMatch[1])
      }
    }
  }

  // Parse Inscribed Ultimatum lines (Challenge / Reward / Requires Sacrifice).
  // Lives in the metadata section the in-game tooltip puts above the modifier
  // block. We capture as raw text; the trade-side stat-matcher resolves the
  // human-readable label to the internal API id.
  let ultimatumChallenge: string | undefined
  let ultimatumRewardText: string | undefined
  let ultimatumRequired: string | undefined
  if (baseType === 'Inscribed Ultimatum') {
    for (const section of sections) {
      for (const line of section.split('\n').map((l) => l.trim())) {
        const ch = line.match(/^Challenge:\s*(.+)$/)
        if (ch) ultimatumChallenge = ch[1].trim()
        const rw = line.match(/^Reward:\s*(.+)$/)
        if (rw) ultimatumRewardText = rw[1].trim()
        const rs = line.match(/^Requires Sacrifice:\s*(.+?)(?:\s*x\d+)?$/)
        if (rs) ultimatumRequired = rs[1].trim()
      }
    }
  }

  // Parse Chronicle of Atzoatl rooms
  const atzoatlOpenRooms: string[] = []
  const atzoatlObstructedRooms: string[] = []
  if (baseType === 'Chronicle of Atzoatl') {
    for (const section of sections) {
      const lines = section
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      if (lines[0] !== 'Open Rooms:') continue
      let target = atzoatlOpenRooms
      for (let li = 1; li < lines.length; li++) {
        const line = lines[li]
        if (line === 'Obstructed Rooms:') {
          target = atzoatlObstructedRooms
          continue
        }
        const m = line.match(/^(.+?)\s*(?:\(Tier \d+\))?$/)
        if (m) target.push(m[1].trim())
      }
    }
  }

  // Parse Grants Skill lines (PoE2 uniques/rune-corrupted items).
  // Scan every section for lines matching "Grants Skill: Level N <SkillName>".
  // Multiple granted skills on one item are all captured.
  const grantedSkills: string[] = []
  const GRANTS_SKILL_RE = /^Grants Skill: Level \d+ /
  for (const section of sections) {
    for (const line of section.split('\n').map((l) => l.trim())) {
      if (GRANTS_SKILL_RE.test(line)) grantedSkills.push(line)
    }
  }

  // Parse enchant and imbue lines
  const imbues: string[] = []
  for (const section of sections) {
    let inEnhancement = false
    for (const line of section.split('\n').map((l) => l.trim())) {
      if (!line) continue
      // Advanced-mod headers set the context for the stat lines beneath them.
      // A { Enhancement } / { Corruption Enhancement } header means the lines
      // that follow are enchants; any other header (or a non-header line) ends
      // that context so unrelated mods aren't swept in.
      if (line.startsWith('{')) {
        inEnhancement = ENHANCEMENT_HEADER.test(line)
        continue
      }
      if (line.endsWith('(enchant)') && !line.startsWith('(')) {
        enchants.push(line.replace(/\s*\(enchant\)$/, '').trim())
        continue
      }
      if (RUNE_SUFFIX.test(line) && !line.startsWith('(')) {
        runes.push(line.replace(RUNE_SUFFIX, '').trim())
        continue
      }
      if (inEnhancement && !line.startsWith('(')) {
        enchants.push(cleanAdvancedModLine(line))
        continue
      }
      if (line.startsWith('Supported by Level')) {
        imbues.push(line)
      }
    }
  }

  // Parse advanced mod data if available (advanced copy format)
  const advancedMods = parseAdvancedMods(text)

  // If advanced mods are available, rebuild implicits and explicits from them
  // since the advanced format doesn't use "(implicit)" suffixes
  if (advancedMods.length > 0) {
    implicits.length = 0
    explicits.length = 0
    for (const am of advancedMods) {
      const stripped = am.lines
        .filter((l) => !l.startsWith('(')) // Skip parenthetical descriptions
        .map(cleanAdvancedModLine)
        .filter(Boolean)
      // For multi-line mods: push the individual lines (for hybrid mods that have two
      // independent stats under one affix header) AND every contiguous run of two or
      // more lines. The whole-block run covers genuine multi-line stats ("Passives
      // granting Fire Resistance...\nalso grant increased Maximum Life..."); the
      // shorter runs cover a block that mixes the two shapes -- e.g. the "Tacati's"
      // prefix, whose two-line trigger stat sits above an independent "increased
      // Spell Damage" line, so neither a single line nor the whole block matches it
      // and the mod disappeared entirely (#559). The stat matcher picks the best match
      // by text length; dropFragmentDuplicates then discards every run that only
      // resolved through the loose substring fallbacks, so the extra candidates cannot
      // surface as duplicate rows.
      pushLinesAndRuns(am.type === 'implicit' ? implicits : explicits, stripped)
    }
  }

  // A Viscera's roll is an implicit (trade indexes it on implicit.* ids), but a
  // plain copy prints it bare, with no "(implicit)" suffix and no header. The
  // generic section scan only keeps lines shaped like "+N" / "N%", so it dropped
  // value-less rolls ("Your Chaos Damage can Freeze") and bare-integer ones
  // ("Reflects 467 Cold Damage to Melee Attackers") as flavour. The roll always
  // sits in the section right after "Item Level:", so read it from there whole.
  const visceraRoll = itemClass === 'Viscera' && advancedMods.length === 0 ? visceraRollLines(sections) : null
  if (visceraRoll) {
    explicits.length = 0
    implicits.length = 0
    pushLinesAndRuns(implicits, visceraRoll)
  }
  // Fallback when the item-level line isn't found (a non-English client): move
  // whatever the section scan filed as explicits.
  if (itemClass === 'Viscera' && explicits.length > 0) {
    implicits.push(...explicits)
    explicits.length = 0
  }

  // Unrevealed veiled affixes print as a bare "Veiled Prefix" / "Veiled Suffix" line.
  // They are not stats: drop them from the explicits and flag the item, which trade
  // filters with misc_filters.veiled (#693).
  const veiled = removeVeiledLines(explicits)

  const itemSize = getItemSizes()[itemClass]

  return {
    originalItemText: text,
    itemClass,
    rarity,
    name: isVaalGem ? vaalGemType(cleanName) : cleanName,
    baseType: isVaalGem ? vaalGemType(baseType) : baseType,
    mapTier,
    itemLevel,
    quality,
    sockets,
    linkedSockets,
    armour,
    evasion,
    energyShield,
    ward,
    block,
    reqStr,
    reqDex,
    reqInt,
    requiredLevel,
    corrupted,
    twiceCorrupted,
    hasVaalUniqueMod,
    identified,
    ...(unidentifiedItemTier != null ? { unidentifiedItemTier } : {}),
    mirrored,
    sanctified,
    synthesised,
    fractured,
    transfigured,
    ...(vaalGem ? { vaalGem: true } : {}),
    blighted,
    uberBlighted,
    scourged,
    vestigial,
    foulborn,
    zanaMemory,
    implicitCount,
    gemLevel,
    stackSize,
    maxStackSize,
    influence,
    explicits,
    implicits,
    enchants,
    runes,
    imbues,
    ...(grantedSkills.length > 0 ? { grantedSkills } : {}),
    ...(memoryStrands != null ? { memoryStrands } : {}),
    ...(intangibility != null ? { intangibility } : {}),
    ...(advancedMods.length > 0 ? { advancedMods } : {}),
    ...(mapQuantity != null ? { mapQuantity } : {}),
    ...(mapRarity != null ? { mapRarity } : {}),
    ...(mapPackSize != null ? { mapPackSize } : {}),
    ...(mapReward != null ? { mapReward } : {}),
    ...(mapMoreScarabs != null ? { mapMoreScarabs } : {}),
    ...(mapMoreCurrency != null ? { mapMoreCurrency } : {}),
    ...(mapMoreMaps != null ? { mapMoreMaps } : {}),
    ...(mapMoreDivCards != null ? { mapMoreDivCards } : {}),
    ...(mapRevives != null ? { mapRevives } : {}),
    ...(mapDropChance != null ? { mapDropChance } : {}),
    ...(mapGold != null ? { mapGold } : {}),
    ...(mapMagicMonsters != null ? { mapMagicMonsters } : {}),
    ...(mapRareMonsters != null ? { mapRareMonsters } : {}),
    ...(chartZone != null ? { chartZone } : {}),
    ...(chartShape != null ? { chartShape } : {}),
    ...(scryingArea != null ? { scryingArea } : {}),
    ...(mercenaryBuild != null ? { mercenaryBuild } : {}),
    ...(mercenaryLevel != null ? { mercenaryLevel } : {}),
    ...(mercenarySkills != null ? { mercenarySkills } : {}),
    ...(physDamageMin != null ? { physDamageMin, physDamageMax } : {}),
    ...(eleDamageAvg != null ? { eleDamageAvg } : {}),
    ...(chaosDamageAvg != null ? { chaosDamageAvg } : {}),
    ...(attacksPerSecond != null ? { attacksPerSecond } : {}),
    ...(critChance != null ? { critChance } : {}),
    ...(itemSize ? { width: itemSize[0], height: itemSize[1] } : {}),
    ...(heistJobs.length > 0 ? { heistJobs } : {}),
    ...(heistTarget ? { heistTarget } : {}),
    ...(monsterLevel != null ? { monsterLevel } : {}),
    ...(wingsRevealed != null ? { wingsRevealed, wingsTotal } : {}),
    ...(storedExperience != null ? { storedExperience } : {}),
    ...(veiled ? { veiled } : {}),
    ...(logbookFactions.length > 0 ? { logbookFactions } : {}),
    ...(logbookBosses.length > 0 ? { logbookBosses } : {}),
    ...(atzoatlOpenRooms.length > 0 || atzoatlObstructedRooms.length > 0
      ? { atzoatlRooms: [...atzoatlOpenRooms, ...atzoatlObstructedRooms], atzoatlOpenCount: atzoatlOpenRooms.length }
      : {}),
    ...(ultimatumChallenge != null ? { ultimatumChallenge } : {}),
    ...(ultimatumRewardText != null ? { ultimatumRewardText } : {}),
    ...(ultimatumRequired != null ? { ultimatumRequired } : {}),
    // Default areaLevel to the higher of itemLevel and the endgame baseline.
    // Currency (no itemLevel) and low-itemLevel gear inspected outside a known
    // endgame zone both fall back to endgame so AreaLevel-gated leveling rules
    // don't win. Genuine endgame drops (itemLevel above the baseline, e.g. T17
    // / Wraeclast bosses in PoE1) keep their actual itemLevel. The zone override
    // in evaluation.ts corrects this in-zone.
    areaLevel: Math.max(itemLevel, endgameAreaLevel(getPoeVersion())),
  }
}

/** Parse a whole number that may carry locale thousands separators. GGG groups large
 *  numbers differently per client language -- commas in English, spaces (including
 *  non-breaking ones) elsewhere -- and a Facetor's Lens copied from a space-grouping
 *  client parsed "750 000 000" as 750 (#539). These fields are always integers, so
 *  every non-digit in the value is a separator. */
function parseGroupedInt(text: string): number {
  return parseInt(text.replace(/\D/g, ''), 10)
}

function extractNum(lines: string[], prefix: string): number | null {
  const line = lines.find((l) => l.startsWith(prefix))
  if (!line) return null
  const match = line.replace(prefix, '').match(/\d+/)
  return match ? parseInt(match[0], 10) : null
}

/** Like `extractNum` but returns the trimmed remainder of the line -- for label
 *  lines whose value is text ("Chart Shape: Straight"). */
function extractStr(lines: string[], prefix: string): string | undefined {
  const line = lines.find((l) => l.startsWith(prefix))
  if (!line) return undefined
  const value = line.slice(prefix.length).trim()
  return value || undefined
}

/** Like `extractNum` but keeps decimal precision -- for lines like "Attacks per
 *  Second: 1.45" or "Critical Strike Chance: 6.30%". */
function extractFloat(lines: string[], prefix: string): number | undefined {
  const line = lines.find((l) => l.startsWith(prefix))
  if (!line) return undefined
  const match = line.match(/(\d+(?:\.\d+)?)/)
  return match ? parseFloat(match[1]) : undefined
}

/** A support line inside a Mercenary Warrant skill block, e.g.
 *  "Greater Critical Chance (Tier: 3)". The tier is part of the support's
 *  identity on trade (its own stat id), not a value on it. */
const MERCENARY_SUPPORT_LINE = /\(Tier: \d+\)$/

/**
 * Skill blocks on a Mercenary Warrant. Everything between the "Build:" section
 * and the closing "Right click this item..." description is one section per
 * skill: the skill name on the first line, its supports below it. A skill with
 * no supports (an aura like Grace) is a one-line section, which is why the shape
 * check -- name line, then nothing but support lines -- is what identifies a
 * block rather than its length.
 */
function parseMercenarySkills(sections: string[]): MercenarySkill[] | undefined {
  const buildIdx = sections.findIndex((s) => s.split('\n').some((l) => l.trim().startsWith('Build:')))
  if (buildIdx === -1) return undefined

  const out: MercenarySkill[] = []
  for (const section of sections.slice(buildIdx + 1)) {
    const lines = section
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) continue
    // The description block closes the skill list; a trade "Note: ~b/o" section
    // can only follow it, so stopping here covers both.
    if (lines.some((l) => l.startsWith('Right click') || l.startsWith('Can be used'))) break
    const [name, ...supports] = lines
    // Skill names carry neither a tier nor a "Key: value" shape. Anything else
    // in this stretch is a section we don't recognise -- skip it rather than
    // emitting a chip that resolves to nothing.
    if (MERCENARY_SUPPORT_LINE.test(name) || name.includes(':')) continue
    if (!supports.every((l) => MERCENARY_SUPPORT_LINE.test(l))) continue
    out.push({ name, supports })
  }
  return out.length > 0 ? out : undefined
}

function computeLinkedSockets(sockets: string): number {
  if (!sockets) return 0
  const groups = sockets.split(' ')
  return Math.max(...groups.map((g) => g.split('-').length))
}

/**
 * Rough heuristic: explicit mods appear in the last substantive section
 * before cosmetic/corruption lines. Implicit mods appear right after sockets/requirements.
 */
function parseModSections(sections: string[], explicits: string[], implicits: string[], itemClass?: string): void {
  // Charms expose their rollable affixes as bare-integer lines ("Recover 17 Mana
  // when Used") with no % or sign, which the generic mod heuristic treats as
  // flavour and drops. The charm-only branches below recognize those lines and
  // skip the charm's intrinsic state block so it isn't mistaken for affixes.
  const isCharm = itemClass === 'Charms'
  const skipPrefixes = [
    'Item Class:',
    'Rarity:',
    'Sockets:',
    'Item Level:',
    'Quality:',
    'Requirements:',
    'Level:',
    'Str:',
    'Dex:',
    'Int:',
    'Note:',
    'Evasion Rating:',
    'Armour:',
    'Energy Shield:',
    'Ward:',
    'Runic Ward:',
    'Stack Size:',
    'Corrupted',
    'Unidentified',
    'Mirrored',
    'Sanctified',
    'Synthesised',
    'Right click',
    'Shift click',
    'Place into',
    'Can be used',
    'Physical Damage:',
    'Elemental Damage:',
    'Critical Strike Chance:',
    'Critical Hit Chance:',
    'Attacks per Second:',
    'Weapon Range:',
    'Map Area:',
    'Build:',
    'Mercenary Level:',
    'Monster Level:',
    'Reward:',
    'One Handed',
    'Two Handed',
    'Talisman Tier:',
    'Map Tier:',
    'Cost & Reservation',
  ]

  // A charm's intrinsic block ("Lasts 3 Seconds", "Consumes 30 of 40 Charges on
  // use", "Currently has 40 Charges", "Grants Immunity to Ignite") is runtime
  // state / base effect, never a rollable affix -- exclude it so it can't be
  // picked as the explicit section.
  if (isCharm) skipPrefixes.push('Lasts ', 'Consumes ', 'Currently has ', 'Grants Immunity')

  // Whole-line skips. PoE1 prints a bare weapon-type line ("Bow", "Staff", "Wand")
  // under the name; as prefixes these also ate real mods like "Bow Attacks fire 2
  // additional Arrows", dropping them from the explicits (#697).
  const skipSuffixes = ['--------', 'Bow', 'Staff', 'Wand']

  const isModLine = (line: string): boolean =>
    line.length > 0 &&
    !skipPrefixes.some((p) => line.startsWith(p)) &&
    !skipSuffixes.some((s) => line === s) &&
    !line.match(/^\d+$/) &&
    !line.startsWith('{') // Skip advanced mod headers like { Prefix Modifier "..." }

  // First pass: any line ending with (implicit) goes to implicits
  for (const section of sections) {
    const lines = section
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    for (const line of lines) {
      if (line.endsWith('(implicit)')) {
        implicits.push(line.replace(/(\d+(?:\.\d+)?)\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/g, '$1'))
      }
    }
  }

  // Find explicit section: scan sections for mod-like content
  // Skip sections that are purely: header, defenses, requirements, sockets, ilvl, implicits, flavour, corrupted
  const isImplicitSection = (s: string): boolean => s.split('\n').some((l) => l.trim().endsWith('(implicit)'))
  const isFlavourOrMeta = (s: string): boolean => {
    const lines = s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    // Flavour text sections have no mod-like patterns (no numbers with +/%).
    // Charm affixes can be bare integers ("Recover 17 Mana when Used"), so for
    // charms any digit counts as a mod pattern.
    return lines.every(
      (l) => !l.match(/[+-]\d|^\d+%|\d+(?:\.\d+)?%/) && !l.endsWith('(crafted)') && !(isCharm && /\d/.test(l)),
    )
  }

  const modSections = sections.filter((s) => {
    const lines = s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    if (!lines.some(isModLine)) return false
    if (isImplicitSection(s)) return false
    // Skip single-word/short sections that are likely flavour or labels
    if (
      lines.length === 1 &&
      lines[0].length < 20 &&
      !lines[0].match(/[+-]\d|^\d+%/) &&
      !(isCharm && /\d/.test(lines[0]))
    )
      return false
    return true
  })

  // The last mod section that contains actual mod patterns is the explicit section
  // Note: if advanced mods are parsed, explicits come from there instead
  // Work backwards, skip flavour text
  for (let i = modSections.length - 1; i >= 0; i--) {
    const lines = modSections[i]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .filter(isModLine)
    const hasRealMods = lines.some(
      (l) =>
        l.match(/[+-]\d|^\d+%|\d+(?:\.\d+)?%/) ||
        l.endsWith('(crafted)') ||
        l.startsWith('Adds ') ||
        // Signless whole-number mods that the sign/percent patterns miss, e.g.
        // Voices' "Allocates 2 Sinister Jewel sockets" -- without this the
        // backward scan treats the section as flavour and drops the explicit.
        l.startsWith('Allocates ') ||
        (isCharm && /\d/.test(l)),
    )
    if (hasRealMods || !isFlavourOrMeta(modSections[i])) {
      const modLines = lines
        // Socketed-rune lines (" (rune)") are captured separately into runes[] and
        // matched against rune.*, so drop them here the same way implicits are.
        .filter((l) => !l.endsWith('(implicit)') && !RUNE_SUFFIX.test(l))
        // Strip advanced roll range notation: "41(39-42)%" -> "41%"
        .map((l) => l.replace(/(\d+(?:\.\d+)?)\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/g, '$1'))
      for (let li = 0; li < modLines.length; li++) {
        explicits.push(modLines[li])
        // A mod too long for the item panel wraps onto the next line. A basic
        // copy has no advanced-mod headers to group the halves, so offer the
        // pair joined as well. Two tells: the continuation starts lowercase
        // (most real mod lines start with a capital, a digit or a sign), or the
        // previous line ends on a dangling function word. The leftover half-line
        // rows are dropped downstream by dropFragmentDuplicates.
        if (li > 0 && (/^[a-z]/.test(modLines[li]) || DANGLING_WRAP_TAIL.test(modLines[li - 1])))
          explicits.push(`${modLines[li - 1]}\n${modLines[li]}`)
      }
      break
    }
  }
}

/** Push each line, then every contiguous run of two or more lines joined by "\n".
 *  The runs cover genuine multi-line stats and blocks that mix the two shapes
 *  (#559); the matcher picks by text length and dropFragmentDuplicates discards
 *  runs that only resolved through loose substring fallbacks. */
function pushLinesAndRuns(target: string[], lines: string[]): void {
  for (const line of lines) target.push(line)
  for (let start = 0; start < lines.length; start++) {
    for (let end = start + 2; end <= lines.length; end++) {
      target.push(lines.slice(start, end).join('\n'))
    }
  }
}

const VISCERA_DESCRIPTION = /^Take this to the Wickerman\b/

/** A plain-copy Viscera's roll lines: the section right after "Item Level:". The
 *  layout is fixed (slot, optional requirements, item level, rolls, then a unique's
 *  flavour text and the "Take this to the Wickerman" description), so the section
 *  after the item level is the roll block whatever shape its lines have. Null when
 *  that section is missing or is the description itself. */
function visceraRollLines(sections: string[]): string[] | null {
  const ilvlIdx = sections.findIndex((s) => s.split('\n').some((l) => l.trim().startsWith('Item Level:')))
  if (ilvlIdx === -1 || ilvlIdx + 1 >= sections.length) return null
  const lines = sections[ilvlIdx + 1]
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length === 0 || VISCERA_DESCRIPTION.test(lines[0])) return null
  return lines.map((l) => l.replace(/(\d+(?:\.\d+)?)\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/g, '$1'))
}

const VEILED_LINE = /^Veiled (Prefix|Suffix)$/

/** Remove "Veiled Prefix" / "Veiled Suffix" lines (including multi-line runs that
 *  contain one) from `explicits` in place; true when any were present. */
function removeVeiledLines(explicits: string[]): boolean {
  let found = false
  for (let i = explicits.length - 1; i >= 0; i--) {
    if (explicits[i].split('\n').some((l) => VEILED_LINE.test(l))) {
      explicits.splice(i, 1)
      found = true
    }
  }
  return found
}

/**
 * Parse advanced mod info from the advanced-copy clipboard format.
 * Looks for lines like: { Prefix Modifier "Hummingbird's" (Tier: 1) -- Defences, Evasion }
 * followed by mod text lines like: 41(39-42)% increased Evasion and Energy Shield
 */
function parseAdvancedMods(text: string): AdvancedMod[] {
  const mods: AdvancedMod[] = []
  const lines = text.split('\n').map((l) => l.trim())

  // Match: { [Qualifier ]Prefix/Suffix/Implicit/Unique Modifier "Name" (Tier: N) -- Tags }
  // Name and Tier are optional (implicits and uniques may omit them).
  // Eldritch mods use named tiers like (Exquisite), (Grand) instead of (Tier: N).
  // The leading qualifier (Fractured/Desecrated/Master Crafted/Searing Exarch/...) is
  // matched generically as "any words before the Prefix/Suffix/... keyword" so a new
  // GGG-added qualifier still registers as a header and doesn't merge into the prior mod
  // (issue: Desecrated mods absorbed the next affix). Specific qualifiers that drive flags
  // (fractured, master crafted, eldritch, foulborn) are still keyed off the captured text.
  const headerPattern =
    /^\{\s*((?:[A-Za-z]+\s+)*?)(Prefix|Suffix|Implicit|Unique)\s+Modifier\s*(?:"([^"]*)")?\s*(?:\((?:(?:Tier|Rank):\s*(\d+)|[A-Za-z]+)\))?\s*(?:[—-]+\s*(.+))?\s*\}$/

  let currentMod: AdvancedMod | null = null

  for (const line of lines) {
    const match = line.match(headerPattern)
    if (match) {
      if (currentMod) mods.push(currentMod)
      const modPrefix = match[1].trim().toLowerCase() // e.g. "fractured", "master crafted" (PoE1) / "crafted" (PoE2), ""
      const modType = match[2].toLowerCase() // e.g. "prefix", "suffix", "implicit", "unique"
      const isFractured = modPrefix === 'fractured'
      const isCrafted = modPrefix === 'master crafted' || modPrefix === 'crafted'
      const isEldritch = modPrefix === 'searing exarch' || modPrefix === 'eater of worlds'
      const isFoulborn = modPrefix === 'foulborn'
      const rawTags = match[5] ?? ''
      // Parse magnitude multiplier from tag suffix like "— 25% Increased" or "— 8% Increased"
      const multMatch = rawTags.match(/(\d+)%\s+Increased\s*$/)
      const magnitudeMultiplier = multMatch ? 1 + parseInt(multMatch[1], 10) / 100 : undefined
      currentMod = {
        type: (modType === 'unique' ? 'prefix' : modType) as 'prefix' | 'suffix' | 'implicit',
        name: match[3] ?? '',
        tier: match[4] ? parseInt(match[4], 10) : 0,
        tags: rawTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        lines: [],
        ranges: [],
        fractured: isFractured,
        crafted: isCrafted,
        eldritch: isEldritch,
        eldritchSource: isEldritch
          ? modPrefix === 'searing exarch'
            ? 'searing-exarch'
            : 'eater-of-worlds'
          : undefined,
        foulborn: isFoulborn,
        magnitudeMultiplier,
      }
      continue
    }

    // Section separator ends the current mod block (prevents flavour text/notes leaking in)
    if (line === '--------') {
      if (currentMod) {
        mods.push(currentMod)
        currentMod = null
      }
      continue
    }

    // If we're inside a mod block, parse the mod text lines (skip parenthetical descriptions)
    if (currentMod && line && !line.startsWith('{') && !line.startsWith('(')) {
      currentMod.lines.push(line)

      // Forbidden Shako-style rolling supports: when a "Socketed Gems are Supported by"
      // line carries a rolled Level N(min-max) bracket AND "Unscalable Value", the trade
      // API stores it under explicit.indexable_support_* rather than explicit.stat_*.
      // Elder hybrids also say "Unscalable Value" but have a fixed Level N with no
      // bracket — those must stay on the craftable stat_* ids.
      if (/^Socketed Gems are Supported by Level \d+\(/i.test(line) && /\bUnscalable Value\b/i.test(line)) {
        currentMod.randomSupport = true
      }

      // Parse roll ranges: "41(39-42)%", "+140(130-144)", "-18(-20--10)%", or the
      // single-value form a corruption-overrolled fixed mod uses ("85(75)%" -- the
      // value exceeds the listed base). Either bound may carry a leading "+" or "-"
      // sign because hybrid mods roll across zero ("+17(-40-+40)%" on Ventor's res).
      // The "-max" half is optional; when absent the base is a single value, so
      // min === max (issue #378).
      const rangeMatches = line.matchAll(/(-?\d+(?:\.\d+)?)\(([-+]?\d+(?:\.\d+)?)(?:-([-+]?\d+(?:\.\d+)?))?\)/g)
      for (const rm of rangeMatches) {
        const min = parseFloat(rm[2])
        currentMod.ranges.push({
          value: parseFloat(rm[1]),
          min,
          max: rm[3] !== undefined ? parseFloat(rm[3]) : min,
        })
      }
    }
  }

  if (currentMod) mods.push(currentMod)
  return mods
}
