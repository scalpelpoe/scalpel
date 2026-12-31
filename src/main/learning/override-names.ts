// src/main/learning/override-names.ts
import {
  BASE_CHOICE,
  CRAFTING_READY_CHOICE,
  EXACT_CHOICE,
  FRACTURED_MODS_CHOICE,
  type PriceCheckOverride,
} from '@shared/price-check-overrides'
import { getPoeVersion } from '../game-state'
import { statTextById } from '../trade/stat-matcher/stats-cache'

// Ids that aren't trade stats. Their row text holds the item's value, so it can't name them.
const FIXED_NAMES = new Map(
  Object.entries({
    [BASE_CHOICE]: 'Base',
    [CRAFTING_READY_CHOICE]: 'Crafting Ready',
    [EXACT_CHOICE]: 'Exact Values',
    [FRACTURED_MODS_CHOICE]: 'Prioritize fractured mods',
    'defence.armour': 'Armour',
    'defence.base_percentile': 'Base Percentile',
    'defence.block': 'Block',
    'defence.energy_shield': 'Energy Shield',
    'defence.evasion': 'Evasion',
    'heist.heist_max_wings': 'Total Wings',
    'heist.heist_wings': 'Wings Revealed',
    'mageblood-duplicates': 'Duplicates',
    'map.chart_shape': 'Chart Shape',
    'map.map_completion_reward': 'Completion Reward',
    'map.map_gold': 'Gold',
    'map.map_iiq': 'Map Quantity',
    'map.map_iir': 'Map Rarity',
    'map.map_magic_monsters': 'Monster Effectiveness',
    'map.map_packsize': 'Pack Size',
    'map.map_rare_monsters': 'Monster Rarity',
    'map.map_revives': 'Revives',
    'map.map_tier': 'Map Tier',
    'misc.area_level': 'Area Level',
    'misc.basetype': 'Base Type',
    'misc.chart_zone': 'Chart Zone',
    'misc.corrupted': 'Corrupted',
    'misc.exclude_elder': 'Exclude Elder',
    'misc.exclude_enchanted': 'Exclude Enchanted',
    'misc.foulborn': 'Foulborn',
    'misc.fractured': 'Fractured',
    'misc.gem_level': 'Gem Level',
    'misc.gem_sockets': 'Gem Sockets',
    'misc.gem_transfigured': 'Transfigured',
    'misc.identified': 'Unidentified',
    'misc.ilvl': 'Item Level',
    'misc.intangibility': 'Intangibility',
    'misc.memory_level': 'Memory Strands',
    'misc.mercenary_build': 'Mercenary Build',
    'misc.mercenary_level': 'Mercenary Level',
    'misc.mirrored': 'Mirrored',
    'misc.quality': 'Quality',
    'misc.rarity': 'Item Rarity',
    'misc.req_level': 'Level Requirement',
    'misc.rune_base': 'Rune Base',
    'misc.sanctified': 'Sanctified',
    'misc.scrying_area': 'Map Area',
    'misc.stored_experience': 'Stored Experience',
    'misc.synthetic_ilvl': 'Item Level (Preset)',
    'misc.twice_corrupted': 'Twice Corrupted',
    'misc.unidentified_tier': 'Unidentified Tier',
    'misc.veiled': 'Veiled',
    'misc.vestigial': 'Vestigial',
    'socket.links': 'Linked Sockets',
    'socket.rune_sockets': 'Augmentable Sockets',
    'socket.white_sockets': 'White Sockets',
    'ultimatum.challenge': 'Challenge',
    'ultimatum.input': 'Sacrifice',
    'ultimatum.output': 'Specific Reward',
    'ultimatum.reward': 'Reward',
    'weapon.aps': 'Attacks per Second',
    'weapon.cdps': 'Chaos DPS',
    'weapon.damage': 'Damage',
    'weapon.dps': 'Total DPS',
    'weapon.edps': 'Elemental DPS',
    'weapon.pdps': 'Physical DPS',
  }),
)

/** "searing_exarch" -> "Searing Exarch" */
function titleCase(slug: string): string {
  return slug
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function fixedName(id: string): string | undefined {
  if (id === 'weapon.crit') return getPoeVersion() === 2 ? 'Critical Hit Chance' : 'Critical Strike Chance'
  if (id === 'defence.ward') return getPoeVersion() === 2 ? 'Runic Ward' : 'Ward'
  if (id === 'map.map_bonus') return getPoeVersion() === 2 ? 'Drop Chance' : 'Atlas Drops'
  const listed = FIXED_NAMES.get(id)
  if (listed) return listed
  if (id.startsWith('misc.influence_')) return titleCase(id.slice('misc.influence_'.length))
  if (id === 'heist.heist_counter_thaumaturgy') return 'Counter-Thaumaturgy'
  if (id.startsWith('heist.heist_')) return titleCase(id.slice('heist.heist_'.length))
  return undefined
}

function catalogName(id: string): string | undefined {
  const text = statTextById(id)
  if (!text) return undefined
  const source = id.split('.', 1)[0]
  return source === 'explicit' ? text : `${text} (${source})`
}

/** The name of a saved override in the settings list. */
export function overrideName({ id, option, text }: PriceCheckOverride): string {
  // Rows that share an id and differ by option are only told apart by their own text.
  if (option !== undefined && text) return text
  return catalogName(id) ?? fixedName(id) ?? (text || id)
}
