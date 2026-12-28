// Which bases a "local" stat can work on. Only for armour that no source names: for a mod with spawn weights the
// weights are right, also on the few bases without the defence.

// RePoE's name of a base's defence -> the stats that change it
const CHANGES_DEFENCE = {
  armour: /^local_(base_)?physical_damage_reduction_rating(_\+%)?$/,
  evasion: /^local_(base_)?evasion_rating(_\+%)?$/,
  energy_shield: /^local_energy_shield(_\+%)?$/,
  ward: /^local_(base_)?ward(_\+%)?$/,
  block: /^local_(additional_)?block_chance_\+?%$/,
}

/** Whether the base has what the mod's local stats change. */
export function localFits(mod, base) {
  return (mod.stats ?? []).every(({ id }) =>
    Object.entries(CHANGES_DEFENCE).every(([defence, stats]) => !stats.test(id) || base.properties?.[defence]),
  )
}
