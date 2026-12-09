import { z } from 'zod'
import { keystonesFor } from '../keystones'
import type { NinjaCharacter } from './ninja-types'
import { dropNulls } from './poe-ninja'

/** A partner endpoint's answer: GGG's own `Character` object (api.pathofexile.com
 *  `/character/poe2/<name>`), passed through inside a small envelope. This module turns
 *  it into the character shape the rest of Scalpel Stream already reads, so normalize,
 *  tiers, prices and the snapshot contract stay as they are.
 *
 *  Differences from poe.ninja's model, all handled here:
 *   - implicit/explicit mods are `{ description, flags }` objects (GGG 3.29.0); the
 *     fractured/crafted/desecrated/mutated arrays are gone and live in `flags`
 *   - flasks and charms sit in `equipment` under inventoryId "Flask"
 *   - `frameType` is deprecated; `rarity` and `frameTypeId` remain
 *  Not in GGG's data at all: mod ids (tier badges), keystone names, the active weapon
 *  set and a Path of Building code. */

const items = z.array(z.unknown()).catch([])

export const GggCharacterResponseSchema = z.object({
  schema: z.literal(1),
  account: z.string().nullish().catch(null),
  fetchedUtc: z.string(),
  minRefreshSeconds: z.number().positive().optional().catch(undefined),
  character: z.object({
    name: z.string(),
    class: z.string(),
    level: z.number(),
    league: z.string().nullish().catch(null),
    current: z.boolean().optional().catch(undefined),
    equipment: items,
    skills: items,
    jewels: items,
    passives: z
      .object({
        hashes: z.array(z.number()).catch([]),
        specialisations: z.record(z.string(), z.array(z.number())).optional().catch(undefined),
      })
      .optional()
      .catch(undefined),
  }),
})

export type GggCharacterResponse = z.infer<typeof GggCharacterResponseSchema>

/** Parses an endpoint body. A server that re-serializes GGG's object through typed models
 *  writes `null` for every absent field; those are dropped first, as for poe.ninja. */
export function parseGggCharacterResponse(body: unknown): GggCharacterResponse | null {
  const parsed = GggCharacterResponseSchema.safeParse(dropNulls(body))
  return parsed.success ? parsed.data : null
}

const FLASK_INVENTORY = 'Flask'

/** GGG's `flags` key -> the array poe.ninja files that kind of mod under. */
const FLAGGED_ARRAYS = {
  fractured: 'fracturedMods',
  crafted: 'craftedMods',
  desecrated: 'desecratedMods',
  mutated: 'mutatedMods',
} as const

const FRAME_BY_RARITY: Record<string, number> = { normal: 0, magic: 1, rare: 2, unique: 3, gem: 4, currency: 5 }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** The rarity words win over the number: GGG numbers runic frames separately (13 for
 *  "RunicRare") where the snapshot builder only knows the six plain frames. "RunicRare"
 *  and "Rare" are both rare; the plain rarity word is the tail. */
function frameFor(item: Record<string, unknown>): number | undefined {
  for (const source of [item.rarity, item.frameTypeId]) {
    if (typeof source !== 'string') continue
    const word = Object.keys(FRAME_BY_RARITY).find((w) => source.toLowerCase().endsWith(w))
    if (word) return FRAME_BY_RARITY[word]
  }
  return typeof item.frameType === 'number' ? item.frameType : undefined
}

/** GGG names an ascended character by the ascendancy's internal id. Names from the
 *  0.5 passive tree export (classes[].ascendancies[].internalId -> name). */
const ASCENDANCY_NAMES: Record<string, string> = {
  Ranger1: 'Deadeye',
  Ranger3: 'Pathfinder',
  Huntress1: 'Amazon',
  Huntress2: 'Spirit Walker',
  Huntress3: 'Ritualist',
  Warrior1: 'Titan',
  Warrior2: 'Warbringer',
  Warrior3: 'Smith of Kitava',
  Mercenary1: 'Tactician',
  Mercenary2: 'Witchhunter',
  Mercenary3: 'Gemling Legionnaire',
  Druid1: 'Oracle',
  Druid2: 'Shaman',
  Witch1: 'Infernalist',
  Witch2: 'Blood Mage',
  Witch3: 'Lich',
  Witch3b: 'Abyssal Lich',
  Sorceress1: 'Stormweaver',
  Sorceress2: 'Chronomancer',
  Sorceress3: 'Disciple of Varashta',
  Monk1: 'Martial Artist',
  Monk2: 'Invoker',
  Monk3: 'Acolyte of Chayula',
}

/** "Huntress2" -> "Spirit Walker". An id this build doesn't know falls back to its base
 *  class ("Duelist4" -> "Duelist"); a plain class or display name passes through. */
export function gggClassName(id: string): string {
  return ASCENDANCY_NAMES[id] ?? id.replace(/^([A-Z][a-z]+)[0-9]+[a-z]?$/, '$1')
}

const SKILL_GROUP_ORDER = ['SkillSlots', 'AscendancySkills']

/** GGG lists skills in no display order. Socketed gems first in skill-panel order, then
 *  ascendancy skills, then skills an item grants. A granted skill with no supports that
 *  both weapon sets carry (Spear Throw) is listed once. */
function orderSkills(skills: unknown[]): unknown[] {
  const rank = (gem: unknown): number => {
    const at = SKILL_GROUP_ORDER.indexOf(inventoryOf(gem) ?? '')
    return at === -1 ? SKILL_GROUP_ORDER.length : at
  }
  const x = (gem: unknown): number => (isRecord(gem) && typeof gem.x === 'number' ? gem.x : 0)
  const seen = new Set<string>()
  return skills
    .map((gem, index) => ({ gem, index }))
    .sort((a, b) => rank(a.gem) - rank(b.gem) || x(a.gem) - x(b.gem) || a.index - b.index)
    .map((e) => e.gem)
    .filter((gem) => {
      if (!isRecord(gem) || inventoryOf(gem) !== null) return true
      if (Array.isArray(gem.socketedItems) && gem.socketedItems.length > 0) return true
      const key = String(gem.typeLine)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

function modText(mod: unknown): string | null {
  if (typeof mod === 'string') return mod
  return isRecord(mod) && typeof mod.description === 'string' ? mod.description : null
}

/** One GGG item -> the item JSON NinjaItemDataSchema parses. Children are converted too. */
export function gggItemData(input: unknown): unknown {
  if (!isRecord(input)) return input
  const out: Record<string, unknown> = { ...input }

  const frame = frameFor(input)
  if (frame !== undefined) out.frameType = frame

  if (Array.isArray(input.implicitMods)) {
    out.implicitMods = input.implicitMods.map(modText).filter((t): t is string => t !== null)
  }

  if (Array.isArray(input.explicitMods)) {
    const plain: string[] = []
    const flagged: Record<string, string[]> = {}
    for (const mod of input.explicitMods) {
      const text = modText(mod)
      if (text === null) continue
      const flags = isRecord(mod) && isRecord(mod.flags) ? mod.flags : {}
      const key = (Object.keys(FLAGGED_ARRAYS) as Array<keyof typeof FLAGGED_ARRAYS>).find((f) => flags[f] === true)
      if (key) (flagged[FLAGGED_ARRAYS[key]] ??= []).push(text)
      else plain.push(text)
    }
    out.explicitMods = plain
    // A source still sending the separate arrays keeps them; flagged lines add to those.
    for (const array of Object.values(FLAGGED_ARRAYS)) {
      const existing = Array.isArray(input[array])
        ? (input[array] as unknown[]).filter((t) => typeof t === 'string')
        : []
      const lines = [...existing, ...(flagged[array] ?? [])]
      if (lines.length > 0) out[array] = lines
    }
  }

  if (Array.isArray(input.socketedItems)) out.socketedItems = input.socketedItems.map(gggItemData)
  return out
}

function inventoryOf(item: unknown): string | null {
  return isRecord(item) && typeof item.inventoryId === 'string' ? item.inventoryId : null
}

/** The partner response as the character the snapshot builder reads. `fallbackAccount`
 *  is the account the streamer configured, used when the endpoint doesn't name one. */
export function gggToNinjaCharacter(res: GggCharacterResponse, fallbackAccount: string): NinjaCharacter {
  const c = res.character
  const entry = (item: unknown): { itemData: unknown } => ({ itemData: gggItemData(item) })
  return {
    account: res.account ?? fallbackAccount,
    name: c.name,
    league: c.league ?? '',
    level: c.level,
    class: gggClassName(c.class),
    items: c.equipment.filter((i) => inventoryOf(i) !== FLASK_INVENTORY).map(entry),
    flasks: c.equipment.filter((i) => inventoryOf(i) === FLASK_INVENTORY).map(entry),
    jewels: c.jewels.map(entry),
    skills: orderSkills(c.skills).map((gem) => ({
      allGems: [{ name: isRecord(gem) && typeof gem.typeLine === 'string' ? gem.typeLine : undefined, ...entry(gem) }],
    })),
    // GGG sends node ids only. Weapon-set passives count: either set may hold a keystone.
    keystones: keystonesFor([
      ...(c.passives?.hashes ?? []),
      ...Object.values(c.passives?.specialisations ?? {}).flat(),
    ]),
    pathOfBuildingExport: null,
    useSecondWeaponSet: false,
    updatedUtc: res.fetchedUtc,
  }
}
