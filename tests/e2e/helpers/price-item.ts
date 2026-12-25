export function rareBow(life: number) {
  return {
    itemClass: 'Bows',
    rarity: 'Rare',
    name: `Doom Thirst ${life}`,
    baseType: 'Spine Bow',
    mapTier: 0,
    itemLevel: 84,
    quality: 0,
    sockets: '',
    linkedSockets: 0,
    armour: 0,
    evasion: 0,
    energyShield: 0,
    ward: 0,
    block: 0,
    reqStr: 0,
    reqDex: 0,
    reqInt: 0,
    corrupted: false,
    identified: true,
    mirrored: false,
    synthesised: false,
    fractured: false,
    transfigured: false,
    blighted: false,
    scourged: false,
    zanaMemory: false,
    implicitCount: 0,
    gemLevel: 0,
    stackSize: 1,
    influence: [],
    explicits: [`+${life} to maximum Life`, '+40% to Fire Resistance'],
    implicits: [],
    enchants: [],
    imbues: [],
  }
}

export function filtersFor(life: number) {
  return [
    {
      id: 'explicit.stat_3299347043',
      text: '+# to maximum Life',
      value: life,
      min: Math.floor(life * 0.9),
      max: null,
      enabled: true,
      type: 'explicit',
    },
    {
      id: 'explicit.stat_3372524247',
      text: '+#% to Fire Resistance',
      value: 40,
      min: 36,
      max: null,
      enabled: true,
      type: 'explicit',
    },
  ]
}

// Extra rows exercise wrapping, alternating states and scrolling without
// relying on a game, league availability or a live trade search.
const modifiers = [
  '+#% to Cold Resistance',
  '+#% to Lightning Resistance',
  '+# to Strength',
  '+# to Dexterity',
  '+#% to Global Critical Strike Multiplier',
  '#% increased Attack Speed',
  'Gain #% of Physical Damage as Extra Cold Damage',
  '#% increased Damage with Hits and Ailments against Enemies affected by Elemental Ailments',
]
export const statFilters = [
  ...filtersFor(100),
  ...modifiers.map((text, i) => ({
    id: 'explicit.test' + i,
    text,
    value: 36,
    min: 32,
    max: null,
    enabled: i % 2 === 1,
    type: 'explicit',
  })),
]
