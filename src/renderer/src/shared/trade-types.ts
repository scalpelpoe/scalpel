import type { SocketedRune } from '@shared/socketed-rune'

export interface Listing {
  id: string
  price: { amount: number; currency: string } | null
  account: string
  characterName?: string
  online: boolean
  instantBuyout: boolean
  icon?: string
  indexed?: string
  itemData?: {
    name?: string
    baseType?: string
    explicitMods?: string[]
    implicitMods?: string[]
    enchantMods?: string[]
    runeMods?: string[]
    fracturedMods?: string[]
    foulbornMods?: string[]
    craftedMods?: string[]
    desecratedMods?: string[]
    /** Unrevealed veiled affixes, in listing order (#693). Shown as grey "Veiled Mod" lines. */
    veiledSlots?: Array<'prefix' | 'suffix'>
    ilvl?: number
    /** Level needed to equip the item. Absent when it has no level requirement. */
    requiredLevel?: number
    sockets?: Array<{ group: number; sColour: string; rune?: SocketedRune }>
    gemLevel?: number
    quality?: number
    areaLevel?: number
    chartZone?: string
    heistJob?: { skill: string; level: number }
    corrupted?: boolean
    twiceCorrupted?: boolean
    mirrored?: boolean
    sanctified?: boolean
    identified?: boolean
    templeOpenRooms?: string[]
    templeObstructedRooms?: string[]
    storedExperience?: number
    memoryStrands?: number
    /** Allflame crafting (3.29) fail chance, whole percent. Lower is better. */
    intangibility?: number
    /** Trade stat ids by mod domain and displayed line, independent of tier and sort order. */
    modStatIds?: Record<string, Record<string, string>>
    modTiers?: Record<string, { tier: string; name: string; ranges: string }>
    /** `sockets` is how many support gems the skill can hold. */
    grantedSkills?: Array<{ text: string; icon?: string; sockets?: number }>
    /** Mercenary Warrant kit: each skill with the supports linked to it, in the
     *  order the item prints them. */
    mercenarySkills?: Array<{ name: string; icon?: string; supports: Array<{ name: string; tier?: number }> }>
    rarity?: string
    armour?: number
    evasion?: number
    energyShield?: number
    pdps?: number
    edps?: number
    dps?: number
    mapProperties?: Array<{ name: string; value: string }>
    /** The item's in-game Ctrl+C text, built in main from the fetch JSON (#697). */
    copyText?: string
  }
}

export interface BulkListing {
  id: string
  account: string
  characterName?: string
  online: boolean
  stock: number
  pay: { amount: number; currency: string }
  get: { amount: number; currency: string }
  ratio: number
  whisper?: string
}
