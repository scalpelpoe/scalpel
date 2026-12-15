/**
 * Verified PoE2 Turkish (poe2db.tw/tr) tokens and tooltip header rules for
 * client-side regex generation.
 *
 * Verified directly from poe2db.tw/tr:
 * - Waystone tier line: "Yoltaşı (Kademe N)" -> `"me ${n}\\)"`
 * - Character level requirement: "Gerektirdiği: Seviye N" -> `'ği: seviye '`
 * - All 8 Tablet base names (Işın Almış Tablet, Ritüel Tableti, Hezeyan Tableti,
 *   Yarık Tableti, Uçurum Tableti, Tapınak Tableti, Gözetmen Tableti, Keşif Tableti)
 * - Corruption description ("bozar" -> `'bozul'` / `'!bozul'`)
 * - All 22 Vendor item class names and translated gear mods (Resistances, Movement
 *   Speed, Life, Mana, Spirit, Rarity, Attack/Cast Speed, Spell Damage, Skill Levels,
 *   Attributes)
 *
 * Tooltip header conventions (keep dual EN|TR alternation where poe2db.tw/tr
 * renders mixed headers such as "Item Level :" or "10 uses remaining"):
 * - Rarity: "Nadirlik: Normal | Büyülü | Nadir" (`no` / `b` / `na` because Normal and Nadir both start with N)
 * - Item Level: "(m level|eviyesi): "
 * - Quality / Sockets: "(y|e): \\+" / "(ts|ar): S"
 * - Revives: "(le|me): "
 */

export const RARITY_TOKENS_TR = {
  prefix: 'k: ',
  normal: 'no',
  magic: 'b',
  rare: 'na',
} as const

export const WAYSTONE_TIER_PREFIX_TR = 'me '
export const WAYSTONE_REVIVE_PREFIX_TR = '(le|me): '

export const WAYSTONE_QUALIFIER_TOKENS_TR = {
  delirious: '(delir|hezeyan)',
  anyPack: '(al pac|ek grup|ilave grup)',
} as const

export const WAYSTONE_CORRUPTION_TOKENS_TR = {
  corrupted: 'bozul',
  uncorrupted: '!bozul',
} as const

export const WAYSTONE_QUANTIFIER_TOKENS_TR = [
  ['packSize', '(ack siz|p boyut).*'],
  ['monsterEffectiveness', '(ffectiv|etkinli).*'],
  ['monsterRarity', '(er rar|r nadir).*'],
  ['itemRarity', '(m rar|a nadir).*'],
  ['dropChance', '(p c|şma ş).*'],
] as const

export const TABLET_TYPE_TOKENS_TR = {
  irradiated: 'almış',
  ritual: 'tüel',
  delirium: 'zeyan',
  breach: 'yar',
  abyss: 'çurum',
  temple: 'pınak',
  overseer: 'zetmen',
  expedition: 'şif',
} as const

export const TABLET_USES_SUFFIX_TR = ' (us|kul)'

export const VENDOR_TOKENS_TR = {
  itemProperty: {
    quality: '(y|e): \\+',
    sockets: '(ts|ar): S',
  },
  rarity: {
    prefix: 'k: ',
    rare: 'na',
    magic: 'b',
    normal: 'no',
  },
  itemLevelPrefix: '(m level|eviyesi): ',
  characterLevelPrefix: 'ği: seviye ',
  resistances: {
    fire: 'teş d',
    cold: 'ğuk d',
    lightning: 'rım d',
    chaos: 'aos d',
    suffix: '.*',
    combinedPrefix: '(',
    combinedSuffix: ') d',
  },
  movementSpeedPrefix: '%',
  movementSpeedSuffix: ' hareket h',
  movementSpeedAll: '%\\d+ hareket h',
  itemMods: {
    physical: 'ysical damage($| to)',
    spellDamage: 'büyü hasar',
    spirit: 'ruha \\+',
    rarity: 'şya nadir',
    attackSpeed: 'saldırı hız',
    castSpeed: 'kullanma hız',
    maxLife: 'um cana',
    maxMana: 'um manaya',
    skillLevel: 'seviyesine \\+',
    skillLevelMinion: 'minyon yet.*seviyesine',
    skillLevelMelee: 'dövüş yet.*seviyesine',
    skillLevelSpell: 'tüm büyü yet.*seviyesine',
    skillLevelFire: 'ateş büyüsü.*seviyesine',
    skillLevelCold: 'soğuk büyüsü.*seviyesine',
    skillLevelLightning: 'yıldırım büyüsü.*seviyesine',
    skillLevelChaos: 'kaos büyüsü.*seviyesine',
    skillLevelPhysical: 'fiziksel büyü.*seviyesine',
    skillLevelProjectile: 'atış yet.*seviyesine',
    strength: 'kuvvete',
    dexterity: 'çevikliğe',
    intelligence: 'zekâya',
    allAttributes: 'tüm niteliklere',
  },
  itemClassPrefix: '(s|fı): ',
  itemClass: {
    amulets: 'kol',
    rings: 'yüz',
    belts: 'kem',
    daggers: 'han',
    wands: 'değ',
    oneHandMaces: 'tek',
    sceptres: 'sep',
    bows: 'yay',
    staves: 'asa',
    twoHandMaces: 'çift',
    quarterstaves: 'döv',
    spears: 'mız',
    crossbows: 'arb',
    talisman: 'tali',
    gloves: 'eld',
    boots: 'aya',
    bodyArmours: 'göv',
    helmets: 'baş',
    quivers: 'sad',
    foci: 'oda',
    shields: '(kule|arm|kalkan)',
    bucklers: 'küç',
  },
} as const
