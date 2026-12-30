export interface ListingMod {
  text: string
  kind: 'implicit' | 'explicit' | 'crafted' | 'fractured' | 'enchant' | 'rune' | 'desecrated' | 'pseudo'
  statIds: string[]
  affixName: string | null
  tier: string | null
  /** Per-stat roll ranges of the affix (API `mods[0].magnitudes`); absent for string mods and fixed-value affixes. */
  magnitudes?: Array<{ min: number; max: number }>
  /** The ranges of each mod in the line, only when it has more than one ("P6 + P8"). Empty when one can't be read. */
  allMagnitudes?: Array<Array<{ min: number; max: number }>>
}

export interface Listing {
  id: string
  seller: { account: string; character: string | null }
  price: { amount: number; currency: string } | null
  /** Item art on web.poecdn.com; null for any other URL. */
  icon: string | null
  /** When the listing was indexed (ISO time). */
  indexed: string | null
  /** Instant buyout: the listing has a gold fee. */
  instant: boolean
  item: {
    name: string
    typeLine: string
    /** The item's base type (e.g. "Diamond Ring"), without rarity-name decoration; empty when absent. */
    baseType?: string
    ilvl: number | null
    socketCount: number
    /** Art folder, e.g. `Armours/BodyArmours`; null when unknown. */
    category: string | null
    /** Display rarity ("Rare", "Unique"...), absent when the API leaves it out. */
    rarity?: string
    /** Present (true) only on corrupted items. */
    corrupted?: true
    /** Support sockets of each granted skill, in line order; absent when the item grants none. PoE2 only. */
    skillSockets?: number[]
    mods: ListingMod[]
  }
}
