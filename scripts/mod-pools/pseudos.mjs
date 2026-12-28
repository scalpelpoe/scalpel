// When a pseudo stat makes sense for an item: the site works these out from other stats or from the kind of item.

import { categoryLeaves, leafCategory } from './categories.mjs'

// Category ids of both games. An id the game doesn't have covers nothing.
const GEAR = ['weapon', 'armour', 'accessory']
const WITH_AFFIXES = [
  ...[...GEAR, 'jewel', 'flask', 'tincture', 'idol', 'graft', 'chart', 'leaguestone', 'logbook', 'sanctum.relic'],
  ...['heistequipment', 'heistmission', 'map.invitation', 'map.waystone', 'map.tablet', 'map.logbook'],
]
const WORN = ['armour.helmet', 'armour.chest', 'armour.gloves', 'armour.boots']

const byStat = (pseudo, stats) => ({
  pseudo: new RegExp(`^(?:${pseudo})$`),
  when: 'stat',
  stats,
})
const byCategory = (pseudo, categories, more) => ({
  pseudo: new RegExp(`^(?:${pseudo})$`),
  when: 'category',
  categories,
  ...more,
})
const byBase = (pseudo, bases) => ({
  pseudo: new RegExp(`^(?:${pseudo})$`),
  when: 'base',
  bases,
})

const attribute = (names) => new RegExp(`^\\+?# to (?:[\\w, ]+ (?:and|or) |\\w+, .*)?(?:${names}|all Attributes)\\b`)
const resistance = (names) => new RegExp(`^\\+?#% to (?:\\w+ and |all )?(?:${names})\\b.*Resistance`)
const either = (...patterns) => new RegExp(patterns.map((pattern) => pattern.source).join('|'))

const capital = (word) => word[0].toUpperCase() + word.slice(1)
// "Adds # to # Cold Damage", also on weapons ("... (Local)")
const addedDamage = (type) =>
  byStat(`adds_${type}_damage(_to_(attacks|spells))?`, new RegExp(`Adds # to # ${capital(type)} Damage`))
// "increased Fire Damage", and the wider stats the site adds to it
const increasedDamage = (type) =>
  byStat(
    `increased_${type}(_spell)?_damage(_with_attack_skills)?`,
    new RegExp(`increased (?:${capital(type)}|Elemental|Spell)(?: Spell)? Damage`),
  )
const gemLevels = (type) =>
  byStat(
    `total_additional_${type}_gem_levels`,
    new RegExp(`to Level of Socketed (?:.*\\b${capital(type)}\\b.*|Skill )?Gems`, 'i'),
  )

/**
 * `pseudo` is matched to the id after "pseudo.", with a leading "pseudo_" removed.
 * - stat: one of the item's stat texts matches `stats`
 * - category: the item is in one of `categories` (parents count). `affixes` marks rules that never fit a unique.
 * - base: for the few items the site has no category for
 */
export const PSEUDO_RULES = [
  // Strength gives life and Intelligence gives mana, so the site counts them
  byStat('total_life', either(/^\+?# to maximum Life/, attribute('Strength'))),
  byStat('total_mana', either(/^\+?# to maximum Mana/, attribute('Intelligence'))),
  byStat('total_strength', attribute('Strength')),
  byStat('total_dexterity', attribute('Dexterity')),
  byStat('total_intelligence', attribute('Intelligence')),
  byStat('total(_all)?_attributes', attribute('Strength|Dexterity|Intelligence')),
  byStat('total_fire_resistance', resistance('Fire|Elemental')),
  byStat('total_cold_resistance', resistance('Cold|Elemental')),
  byStat('total_lightning_resistance', resistance('Lightning|Elemental')),
  byStat('total_chaos_resistance', resistance('Chaos')),
  byStat('(total(_all)?|count)_elemental_resistances?', resistance('Fire|Cold|Lightning|Elemental')),
  byStat('(total|count)_resistances?', resistance('Fire|Cold|Lightning|Elemental|Chaos')),
  byStat('total_energy_shield', /^\+?# to maximum Energy Shield/),
  byStat('increased_energy_shield', /increased .*Energy Shield/),
  byStat('total_life_regen', /^Regenerate # Life per second/),
  byStat('percent_life_regen', /^Regenerate #% of Life per second/),
  byStat('increased_mana_regen', /increased Mana Regeneration Rate/),
  byStat('increased_movement_speed', /increased Movement Speed/),
  byStat('increased_rarity', /increased Rarity of Items found/),
  byStat('total_attack_speed', /increased Attack (?:and Cast )?Speed/),
  byStat('total_cast_speed', /increased (?:Attack and )?Cast Speed/),
  byStat('(global_)?critical_strike_chance(_for_spells)?', /Critical Strike Chance/),
  byStat('global_critical_strike_multiplier', /Critical Strike Multiplier/),
  byStat('increased_burning_damage', /increased (?:Burning|Fire|Elemental) Damage/),
  byStat('increased_physical_damage', /increased (?:Global )?Physical Damage/),
  byStat('increased_spell_damage', /increased Spell Damage/),
  byStat('increased_elemental_damage(_with_attack_skills)?', /increased Elemental Damage/),
  ...['fire', 'cold', 'lightning'].map(increasedDamage),
  ...['physical', 'fire', 'cold', 'lightning', 'chaos'].map(addedDamage),
  byStat('adds_elemental_damage(_to_(attacks|spells))?', /Adds # to # (?:Fire|Cold|Lightning) Damage/),
  byStat('adds_damage(_to_(attacks|spells))?', /Adds # to # \w+ Damage/),
  byStat('physical_attack_damage_leeched_as_life', /Physical Attack Damage Leeched as Life/),
  byStat('physical_attack_damage_leeched_as_mana', /Physical Attack Damage Leeched as Mana/),
  ...['aura', 'bow', 'chaos', 'cold', 'curse', 'dexterity', 'elemental', 'fire', 'golem', 'intelligence'].map(
    gemLevels,
  ),
  ...['lightning', 'melee', 'minion', 'movement', 'projectile', 'spell', 'strength'].map(gemLevels),
  ...['support', 'vaal', 'warcry'].map(gemLevels),
  byStat('total_additional_(skill_)?gem_levels', /to Level of Socketed .*Gems/),
  byStat('number_of_notable_passive_skills', /1 Added Passive Skill is/),

  byCategory('number_of_(affix|prefix|suffix|empty_\\w+|unrevealed|unrevealed_\\w+)_mods', WITH_AFFIXES, {
    affixes: true,
  }),
  byCategory('number_of_(crafted|desecrated)(_prefix|_suffix)?_mods', WITH_AFFIXES, { affixes: true }),
  byCategory('number_of_fractured_mods', WITH_AFFIXES),
  byCategory('number_of_(implicit|enchant)_mods', WITH_AFFIXES),
  byCategory('has_\\w+_influence|has_influence_count', GEAR),
  byCategory('base_defence_percentile', [...WORN, 'armour.shield']),
  // Exarch and Eater implicits. Ukatoa's Ducat puts one on an amulet (item text).
  byCategory('(searing|tangled)_implicit_tier', [...WORN, 'accessory.amulet'], {
    affixes: true,
  }),
  // Catalysts
  byCategory('jewellery_\\w+_quality', ['accessory.amulet', 'accessory.ring', 'accessory.belt']),
  byCategory('map_\\w+', ['map']),
  byCategory('logbook_\\w+', ['logbook']),
  byCategory('number_of_uses_remaining', ['map.tablet']),
  byBase('temple_\\w+', ['Chronicle of Atzoatl']),
  byBase('lake_\\w+', ['Mirrored Tablet']),
  byBase('ritual_\\w+', ['Blood-filled Vessel']),
]

/** The pseudo ids that fit a base, or a unique on it, that can have `ids`. */
export function pseudoIds(game, base, ids, index, { unique = false } = {}) {
  const texts = [...ids].map((id) => index.text(id))
  const category = leafCategory(game, base)
  const fits = {
    stat: ({ stats }) => texts.some((text) => stats.test(text)),
    category: ({ categories, affixes }) =>
      !(unique && affixes) && categories.some((id) => categoryLeaves(game, id).includes(category)),
    base: ({ bases }) => bases.includes(base.name),
  }
  const rules = PSEUDO_RULES.filter((rule) => fits[rule.when](rule))
  return index.ids.filter((id) => {
    const match = /^pseudo\.(?:pseudo_)?(.*)$/.exec(id)
    return match && rules.some((rule) => rule.pseudo.test(match[1]))
  })
}
