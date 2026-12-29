import type { AdvancedMod } from '@shared/types'
import type { StatFilter } from '../trade'
import type { DefenseValues, ItemInfo } from './context'
import { deriveContext } from './context'
import { getPoeVersion } from '@main/game-state'
import { ITEM_CLASS_TO_CATEGORY } from './item-classes'
import { buildAtzoatlFilters } from './producers/atzoatl'
import { buildBasePercentileFilter } from './producers/base-percentile'
import { buildBaseTypeFilter } from './producers/base-type'
import { buildChartFilters } from './producers/charts'
import { buildRuneBaseFilter } from './producers/rune-base'
import { buildDefenseFilters } from './producers/defenses'
import { buildEnchantFilters } from './producers/enchants'
import { processExplicits } from './producers/explicits'
import { buildGemFilters } from './producers/gems'
import { buildGrantsSkillFilters } from './producers/grants-skill'
import { buildHeistFilters } from './producers/heist'
import { buildImbueFilters } from './producers/imbues'
import { processImplicits } from './producers/implicits'
import { postProcessInscribedUltimatum } from './producers/inscribed-ultimatum'
import { buildLogbookFilters } from './producers/logbook'
import { postProcessMageblood } from './producers/mageblood'
import { buildMapFilters } from './producers/maps'
import { buildMiscFilters } from './producers/misc'
import { emitPseudoFilters } from './producers/pseudo-emit'
import { buildRelicFilters } from './producers/relics'
import { buildRuneFilters } from './producers/rune-mods'
import { buildMercenaryWarrantFilters } from './producers/mercenary-warrant'
import { buildScryingOrbFilters } from './producers/scrying-orb'
import { buildSocketFilters } from './producers/sockets'
import { buildStoredExperienceFilters } from './producers/stored-experience'
import { buildVeiledFilters } from './producers/veiled'
import { buildTabletFilters } from './producers/tablets'
import { buildTimelessFilters } from './producers/timeless'
import { buildUltimatumFilters } from './producers/ultimatum'
import { buildWeaponDpsFilters } from './producers/weapon-dps'
import { applyUniqueOverrides } from './producers/apply-overrides'
import { resolveUniqueOverride } from './producers/overrides'
import { _resetPremiumMatchCacheForTests } from './producers/premium'
import { _resetPseudoMap, ensurePseudoMapBuilt } from './pseudo'
import type { StatEntry } from './stats-cache'
import { _setStatEntries } from './stats-cache'

export { matchModToStat } from './mod-matcher'
export { ensureStatsLoaded } from './stats-cache'
export { ITEM_CLASS_TO_CATEGORY }
export { invalidateStatMatcherCaches } from './cache-invalidation'

// ─── Stat Matcher ─────────────────────────────────────────────────────────────

/** Test hook: seed the in-memory stat list without making network calls.
 *  No-op in production -- callers must use ensureStatsLoaded(). Also clears
 *  the lazily-built pseudo map so it rebuilds from the new entries. */
export function _setStatEntriesForTests(entries: StatEntry[]): void {
  _setStatEntries(entries)
  _resetPseudoMap()
  _resetPremiumMatchCacheForTests()
}

export function matchItemMods(
  explicits: string[],
  implicits: string[],
  defenses?: DefenseValues,
  itemInfo?: ItemInfo,
  advancedMods?: AdvancedMod[],
  defaultPercent = 90,
): StatFilter[] {
  ensurePseudoMapBuilt()
  const ctx = deriveContext({ implicits, explicits, itemInfo, defenses, advancedMods, defaultPercent })

  const implicitsFilters = processImplicits(ctx)
  const explicitsFilters = processExplicits(ctx)
  const relicFilters = buildRelicFilters(ctx)
  const tabletFilters = buildTabletFilters(ctx)
  // Rune mods accumulate pseudo contributions, so build them BEFORE emitPseudoFilters.
  const runeFilters = buildRuneFilters(ctx)
  const pseudoFilters = emitPseudoFilters(ctx.pseudoAccumulator, ctx.pct)

  // Quality normalization: scale stats to 20% quality if item is below 20%
  // Quality affects base phys damage on weapons and base armour/evasion/ES on armour
  const quality = itemInfo?.quality ?? 0
  const qualityNorm = quality < 20 ? 1.2 / (1 + quality / 100) : 1

  // Add defense filters as special "defence" type
  const defenseFilters = buildDefenseFilters(defenses, qualityNorm, ctx.pct)

  // PoE1 base defence percentile chip (issue #467)
  const basePercentileFilters = buildBasePercentileFilter(ctx)

  // Add weapon DPS filters. Spell gems print a crit line too, but trade's weapon
  // filters only match weapons, so one on a gem search finds nothing.
  const weaponFilters = ctx.isGemItem
    ? []
    : buildWeaponDpsFilters(itemInfo, qualityNorm, ctx.pct, getPoeVersion() === 2)

  // Process imbue lines (gem imbued supports)
  const imbueFilters = buildImbueFilters(itemInfo)

  // Process enchant lines (cluster jewel enchantments)
  const enchantFilters = buildEnchantFilters(itemInfo, ctx.hasLocalMods)

  // Socket chips (rune, white, abyssal, links)
  const socketFilters = buildSocketFilters(itemInfo, ctx.explicits, ctx.implicits)

  // Base type chip
  const baseTypeFilters = buildBaseTypeFilter(itemInfo)

  // Rune-base chip (Runeforged / Runemastered toggle)
  const runeBaseFilters = buildRuneBaseFilter(itemInfo)

  // Gem level, transfigured, and gem-quality chips
  const gemFilters = buildGemFilters(itemInfo)

  // Heist job, area level, and wings revealed filters
  const heistFilters = buildHeistFilters(itemInfo)

  // Facetor's Lens stored experience
  const storedExperienceFilters = buildStoredExperienceFilters(itemInfo?.storedExperience)

  // Unrevealed veiled affix chips (#693)
  const veiledFilters = buildVeiledFilters(itemInfo)

  // Inscribed Ultimatum chips
  const ultimatumFilters = buildUltimatumFilters(itemInfo)

  // Logbook faction and boss chips
  const logbookFilters = buildLogbookFilters(itemInfo)

  // Chronicle of Atzoatl room chips
  const atzoatlFilters = buildAtzoatlFilters(itemInfo)

  // Map property chips (Item Quantity, Rarity, Pack Size, More X, 8-mod corrupted)
  const mapFilters = buildMapFilters(itemInfo, advancedMods, ctx.pct)

  // Chart zone, quantity and shape chips
  const chartFilters = buildChartFilters(itemInfo, ctx.pct)

  // Scrying Orb map-area chip
  const scryingOrbFilters = buildScryingOrbFilters(itemInfo)

  // Mercenary Warrant build and level chips
  const mercenaryWarrantFilters = buildMercenaryWarrantFilters(itemInfo)

  // Timeless jewel handling: two toggleable chips - "Any Leader" and specific leader
  const timelessFilters = buildTimelessFilters(itemInfo, advancedMods, explicits)

  // Non-gem quality, ilvl, open prefix/suffix, memory strands, corrupted, rarity,
  // mirrored, unidentified, fractured, and influence chips.
  // Must come AFTER the explicit loop populates explicitsFilters (fractured-chip dependency).
  const miscFilters = buildMiscFilters(itemInfo, advancedMods, explicitsFilters)

  // Granted-skill chips (PoE2 uniques/corrupted items granting skills innately)
  const grantsSkillFilters = buildGrantsSkillFilters(itemInfo)

  const combined: StatFilter[] = [
    ...weaponFilters,
    ...defenseFilters,
    ...basePercentileFilters,
    ...pseudoFilters,
    ...timelessFilters,
    ...imbueFilters,
    ...enchantFilters,
    ...runeFilters,
    ...mapFilters,
    ...chartFilters,
    ...scryingOrbFilters,
    ...mercenaryWarrantFilters,
    ...socketFilters,
    // Rune chip sits before the base-name chip so they read left-to-right as
    // "Runeforged" + "<base>" (the composed type the search sends).
    ...runeBaseFilters,
    ...baseTypeFilters,
    ...gemFilters,
    ...heistFilters,
    ...storedExperienceFilters,
    ...veiledFilters,
    ...ultimatumFilters,
    ...logbookFilters,
    ...atzoatlFilters,
    ...miscFilters,
    ...grantsSkillFilters,
    ...implicitsFilters,
    ...explicitsFilters,
    ...relicFilters,
    ...tabletFilters,
  ]

  let assembled = postProcessInscribedUltimatum(combined, itemInfo)
  assembled = postProcessMageblood(assembled, itemInfo)

  const resolved = resolveUniqueOverride(itemInfo)
  if (resolved) {
    assembled = applyUniqueOverrides(assembled, resolved, { pct: ctx.pct, corrupted: itemInfo?.corrupted ?? false })
  }

  return assembled
}
