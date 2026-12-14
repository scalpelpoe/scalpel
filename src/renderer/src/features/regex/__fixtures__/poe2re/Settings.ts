/* Minimal slice of poe2.re's Settings type, scoped to the keys the fixtures read.
 * Trimmed from poe2/src/settings.ts. */
import type { SelectOption } from './SelectOption'

export interface ResultSettings {
  customText: string
  autoCopy: boolean
}

export enum GroupCondition {
  AND = 'AND',
  OR = 'OR',
}

export interface VendorGroup {
  condition: GroupCondition
  itemProperty: { quality: boolean; sockets: boolean }
  itemType: { rare: boolean; magic: boolean; normal: boolean }
  resistances: { fire: boolean; cold: boolean; lightning: boolean; chaos: boolean }
  movementSpeed: { move30: boolean; move25: boolean; move20: boolean; move15: boolean; move10: boolean }
  itemMods: {
    physical: boolean
    spellDamage: boolean
    elemental: boolean
    coldDamage: boolean
    fireDamage: boolean
    lightningDamage: boolean
    chaosDamage: boolean
    spirit: boolean
    rarity: boolean
    maxLife: boolean
    maxMana: boolean
    attackSpeed: boolean
    castSpeed: boolean
    skillLevel: boolean
    skillLevelMinion: boolean
    skillLevelMelee: boolean
    skillLevelSpell: boolean
    skillLevelFire: boolean
    skillLevelCold: boolean
    skillLevelLightning: boolean
    skillLevelChaos: boolean
    skillLevelPhysical: boolean
    skillLevelProjectile: boolean
    strength: boolean
    intelligence: boolean
    dexterity: boolean
  }
  itemClass: {
    amulets: boolean
    rings: boolean
    belts: boolean
    daggers: boolean
    wands: boolean
    oneHandMaces: boolean
    sceptres: boolean
    bows: boolean
    staves: boolean
    twoHandMaces: boolean
    quarterstaves: boolean
    spears: boolean
    crossbows: boolean
    talisman: boolean
    gloves: boolean
    boots: boolean
    bodyArmours: boolean
    helmets: boolean
    quivers: boolean
    foci: boolean
    shields: boolean
    bucklers: boolean
  }
  itemLevel: { min: number; max: number }
  characterLevel: { min: number; max: number }
}

export interface Settings {
  waystone: {
    resultSettings: ResultSettings
    tier: {
      min: number
      max: number
    }
    rarity: {
      corrupted: boolean
      uncorrupted: boolean
    }
    revives: {
      min: number
      max: number
    }
    /** Upstream calls this `waystone.rarity` and calls corruption `state`; this
     *  fixture's older vintage already uses `rarity` for corruption, so the
     *  normal/magic/rare filter lives here under a distinct name. */
    rarityFilter: { normal: boolean; magic: boolean; rare: boolean }
    modifier: {
      over100: boolean
      round10: boolean
      dropOverX: boolean
      dropOverValue: number
      delirious: boolean
      anyPack: boolean
      prefixSelectType: string
      prefixes: SelectOption[]
      suffixes: SelectOption[]
    }
  }
  vendor: {
    resultSettings: ResultSettings
    vendorGroups: VendorGroup[]
  }
  tablet: {
    resultSettings: ResultSettings
    rarity: { normal: boolean; magic: boolean; rare: boolean }
    type: {
      irradiated: boolean
      ritual: boolean
      delirium: boolean
      breach: boolean
      abyss: boolean
      temple: boolean
      overseer: boolean
      expedition: boolean
    }
    modifier: {
      usesRemaining: boolean
      numUsesRemaining: number
      affixes: SelectOption[]
      affixSelectType: string
      round10: boolean
    }
  }
}
