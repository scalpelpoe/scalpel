import { describe, expect, it } from 'vitest'
import { endgameAreaLevel } from '@shared/poe-item'
import { findMatchingBlocks } from '../filter/matcher'
import { parseFilterFile } from '../filter/parser'
import { getPoeVersion } from '../game-state'
import { parseItemText } from './clipboard'

describe('parseItemText', () => {
  // ---------------------------------------------------------------------------
  // Basic parsing
  // ---------------------------------------------------------------------------

  describe('basic parsing', () => {
    it('keeps the copied text for the Craft of Exile import', () => {
      const text = 'Item Class: Boots\r\nRarity: Normal\r\nRawhide Boots\r\n--------\r\nItem Level: 84'
      expect(parseItemText(text)?.originalItemText).toBe(text)
    })

    it('returns null for empty string', () => {
      expect(parseItemText('')).toBeNull()
    })

    it('returns null for arbitrary text without separators', () => {
      expect(parseItemText('just some random text')).toBeNull()
    })

    it('returns null for text with separator but no Item Class / Rarity', () => {
      expect(parseItemText('hello\n--------\nworld')).toBeNull()
    })

    it('parses item class and rarity from header', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)
      expect(item).not.toBeNull()
      expect(item?.itemClass).toBe('Rings')
      expect(item?.rarity).toBe('Rare')
    })

    it('parses name and base type for Rare items', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.name).toBe('Storm Knuckle')
      expect(item.baseType).toBe('Ruby Ring')
    })

    it('parses name for Normal items (name equals base type)', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Normal',
        'Ruby Ring',
        '--------',
        'Item Level: 12',
        '--------',
        '+27% to Fire Resistance (implicit)',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.name).toBe('Ruby Ring')
      expect(item.baseType).toBe('Ruby Ring')
    })

    it('parses item level', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Normal',
        'Ruby Ring',
        '--------',
        'Item Level: 83',
        '--------',
        '+27% to Fire Resistance (implicit)',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemLevel).toBe(83)
    })

    it('parses Allflame intangibility off the property block (#588)', () => {
      // 3.29 prints it with the property block, as a percentage.
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Oblivion Grip',
        'Manifold Ring',
        '--------',
        'Quality (Life and Mana Modifiers): +20% (augmented)',
        'Intangibility: 67%',
        '--------',
        'Item Level: 84',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      expect(parseItemText(text)!.intangibility).toBe(67)
    })

    it('leaves intangibility undefined on an item that never saw an Allflame craft', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
      ].join('\n')

      expect(parseItemText(text)!.intangibility).toBeUndefined()
    })

    it('parses the level requirement from the requirements section', () => {
      const text = [
        'Item Class: Helmets',
        'Rarity: Rare',
        'Dread Visor',
        'Iron Hat',
        '--------',
        'Armour: 120',
        '--------',
        'Requirements:',
        'Level: 40',
        'Str: 62',
        '--------',
        'Item Level: 55',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      expect(parseItemText(text)!.requiredLevel).toBe(40)
    })

    it('reads the gem level requirement, not the gem property-block level', () => {
      // A gem prints "Level: 20" in its property block before the requirements
      // section. An unscoped read takes the first match and returns the gem level.
      const text = [
        'Item Class: Active Skill Gems',
        'Rarity: Gem',
        'Fireball',
        '--------',
        'Fire, Projectile, Spell, AoE',
        'Level: 20',
        '--------',
        'Requirements:',
        'Level: 70',
        'Int: 155',
        '--------',
        'Deals 1095 to 1643 Fire Damage',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.gemLevel).toBe(20)
      expect(item.requiredLevel).toBe(70)
    })

    it('parses a level requirement the character cannot meet', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Requirements:',
        'Level: 62 (unmet)',
        'Str: 180',
        '--------',
        'Item Level: 86',
      ].join('\n')

      expect(parseItemText(text)!.requiredLevel).toBe(62)
    })

    it('leaves the level requirement absent when the item prints none', () => {
      const text = [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        'Chaos Orb',
        '--------',
        'Stack Size: 5/10',
      ].join('\n')

      expect(parseItemText(text)!.requiredLevel).toBeUndefined()
    })

    it('parses quality', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Quality: +20% (augmented)',
        'Armour: 711 (augmented)',
        '--------',
        'Requirements:',
        'Level: 62',
        'Str: 180',
        '--------',
        'Item Level: 86',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.quality).toBe(20)
    })

    it('parses sockets and linked sockets', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Sockets: R-R-G-B R-B',
        '--------',
        'Item Level: 86',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.sockets).toBe('R-R-G-B R-B')
      expect(item.linkedSockets).toBe(4)
    })
  })

  // ---------------------------------------------------------------------------
  // Item types
  // ---------------------------------------------------------------------------

  describe('item types', () => {
    it('parses a Rare ring', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Requirements:',
        'Level: 48',
        '--------',
        'Item Level: 75',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+42 to maximum Life',
        '+31% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Rings')
      expect(item.rarity).toBe('Rare')
      expect(item.name).toBe('Storm Knuckle')
      expect(item.baseType).toBe('Ruby Ring')
      expect(item.itemLevel).toBe(75)
      expect(item.identified).toBe(true)
    })

    it('parses a Rare body armour with defenses', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Armour: 711 (augmented)',
        '--------',
        'Requirements:',
        'Level: 62',
        'Str: 180',
        '--------',
        'Item Level: 86',
        '--------',
        '+42 to maximum Life',
        '+35% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Body Armours')
      expect(item.baseType).toBe('Astral Plate')
      expect(item.armour).toBe(711)
      expect(item.reqStr).toBe(180)
    })

    it('parses PoE1 Ward header into item.ward', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Arcane Wrap',
        "Occultist's Vestment",
        '--------',
        'Ward: 220',
        '--------',
        'Item Level: 80',
        '--------',
        '+30 to Intelligence',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.ward).toBe(220)
    })

    it('parses PoE2 Runic Ward header into item.ward', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Arcane Wrap',
        "Occultist's Vestment",
        '--------',
        'Runic Ward: 220',
        '--------',
        'Item Level: 80',
        '--------',
        '+30 to Intelligence',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.ward).toBe(220)
    })

    it('parses a Unique item', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Unique',
        'Praxis',
        'Paua Ring',
        '--------',
        'Requirements:',
        'Level: 22',
        '--------',
        'Item Level: 68',
        '--------',
        '+30 to maximum Mana (implicit)',
        '--------',
        '+25 to maximum Mana',
        '-8 to Total Mana Cost of Skills',
        '6% of Damage taken Recouped as Mana',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.rarity).toBe('Unique')
      expect(item.name).toBe('Praxis')
      expect(item.baseType).toBe('Paua Ring')
    })

    it('parses a Magic item and strips affixes to find base type', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Magic',
        'Heated Ruby Ring of the Penguin',
        '--------',
        'Requirements:',
        'Level: 11',
        '--------',
        'Item Level: 25',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+15% to Fire Resistance',
        '+12% to Cold Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.rarity).toBe('Magic')
      expect(item.baseType).toBe('Ruby Ring')
    })

    it('strips magic affixes for bases not in the static list using the advanced-mod header names', () => {
      // PoE2 "Layered Vest" isn't in our shipped Body Armours base list, but
      // the advanced-mod headers tell us which words are the prefix/suffix so
      // cleanBaseType can peel them off as a last resort.
      const text = [
        'Item Class: Body Armours',
        'Rarity: Magic',
        'Sanguine Layered Vest of the Troll',
        '--------',
        'Evasion Rating: 285',
        '--------',
        'Requires: Level 54, 86 Dex',
        '--------',
        'Item Level: 66',
        '--------',
        '{ Prefix Modifier "Sanguine" (Tier: 11) -- Life }',
        '+38(30-39) to maximum Life',
        '{ Suffix Modifier "of the Troll" (Tier: 6) -- Life }',
        '12.4(9.1-13) Life Regeneration per second',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.baseType).toBe('Layered Vest')
    })

    it('strips just the prefix when the magic item has no suffix', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Magic',
        'Sanguine Layered Vest',
        '--------',
        'Evasion Rating: 285',
        '--------',
        'Item Level: 66',
        '--------',
        '{ Prefix Modifier "Sanguine" (Tier: 11) -- Life }',
        '+38(30-39) to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.baseType).toBe('Layered Vest')
    })

    it('strips just the suffix when the magic item has no prefix', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Magic',
        'Layered Vest of the Troll',
        '--------',
        'Evasion Rating: 285',
        '--------',
        'Item Level: 66',
        '--------',
        '{ Suffix Modifier "of the Troll" (Tier: 6) -- Life }',
        '12.4(9.1-13) Life Regeneration per second',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.baseType).toBe('Layered Vest')
    })

    it('parses a Normal item', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Normal',
        'Ruby Ring',
        '--------',
        'Item Level: 1',
        '--------',
        '+27% to Fire Resistance (implicit)',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.rarity).toBe('Normal')
      expect(item.name).toBe('Ruby Ring')
      expect(item.baseType).toBe('Ruby Ring')
    })

    it('strips the PoE2 "Exceptional" extra-socket prefix from the base type', () => {
      // PoE2 prepends "Exceptional" to a white base's name when it has extra rune
      // sockets; it's not part of the base type, so the price checker must peel it
      // off or the trade query finds no matching base. (issue #380)
      const text = [
        'Item Class: Gloves',
        'Rarity: Normal',
        'Exceptional Feathered Mitts',
        '--------',
        'Armour: 149',
        '--------',
        'Requires: Level 59, 73 Str',
        '--------',
        'Sockets: S S ',
        '--------',
        'Item Level: 82',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.baseType).toBe('Feathered Mitts')
    })

    it('parses a PoE2 Uncut Skill Gem with level in the name', () => {
      // PoE2 pastes report the gem level inline on the name line ("Uncut Skill
      // Gem (Level 20)") rather than in a body "Level:" line. `name` keeps the
      // leveled suffix so bulk-exchange ID lookups can use it; `baseType` is
      // stripped so filter `BaseType "Uncut Skill Gem"` still matches.
      const text = [
        'Item Class: Uncut Skill Gems',
        'Rarity: Currency',
        'Uncut Skill Gem (Level 20)',
        '--------',
        'Creates a Skill Gem or Level an existing gem to level 20',
        '--------',
        'Right Click to engrave a Skill Gem.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.name).toBe('Uncut Skill Gem (Level 20)')
      expect(item.baseType).toBe('Uncut Skill Gem')
      expect(item.gemLevel).toBe(20)
    })

    it('parses a regular Gem', () => {
      const text = [
        'Item Class: Active Skill Gems',
        'Rarity: Gem',
        'Fireball',
        '--------',
        'Fire, Projectile, Spell, AoE',
        'Level: 20',
        'Cost & Reservation Multiplier: 110% Mana',
        '--------',
        'Requirements:',
        'Level: 70',
        'Int: 155',
        '--------',
        'Deals 1095 to 1643 Fire Damage',
        '--------',
        'Place into an item socket of the right colour to gain this skill.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Active Skill Gems')
      expect(item.name).toBe('Fireball')
      expect(item.gemLevel).toBe(20)
    })

    it('parses an equipped corrupted PoE2 gem (Essence Drain): uses base+corruption, not display level', () => {
      // Display Level: 26 is inflated by +4 Global Modifiers and +1 Support.
      // Persistent level = 20 (Gem) + 1 (Corruption) = 21.
      const text = [
        'Item Class: Skill Gems',
        'Rarity: Gem',
        'Essence Drain',
        '--------',
        'Spell, Projectile, Chaos, Duration, Repeatable',
        'Level: 26 (augmented)',
        '20 Levels from Gem (Max)',
        '+1 Level from Corruption (augmented)',
        '+4 Levels from Global Modifiers (augmented)',
        '+1 Level from Support (augmented)',
        'Quality: +20% (augmented)',
        '--------',
        'Requires: Level 90, 157 Int',
        '--------',
        'Sockets: G G G G G',
        '--------',
        'Corrupted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.gemLevel).toBe(21)
      expect(item.corrupted).toBe(true)
      expect(item.quality).toBe(20)
    })

    it('parses an equipped non-corrupted PoE2 gem: uses base level only, ignores Global Modifiers', () => {
      // Display Level: 24 is inflated by +4 Global Modifiers.
      // Persistent level = 20 (Gem) + 0 (no Corruption) = 20.
      const text = [
        'Item Class: Skill Gems',
        'Rarity: Gem',
        'Fireball',
        '--------',
        'Spell, Projectile, Fire, AoE',
        'Level: 24 (augmented)',
        '20 Levels from Gem (Max)',
        '+4 Levels from Global Modifiers (augmented)',
        'Quality: +20% (augmented)',
        '--------',
        'Requires: Level 70, 111 Int',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.gemLevel).toBe(20)
    })

    it('parses a PoE2 gem with singular "Level from Gem" and "+1 Level from Corruption"', () => {
      // Proves Level(s) plural tolerance and additive logic.
      // Persistent level = 1 (Gem) + 1 (Corruption) = 2.
      const text = [
        'Item Class: Skill Gems',
        'Rarity: Gem',
        'Fireball',
        '--------',
        'Spell, Projectile, Fire, AoE',
        'Level: 3 (augmented)',
        '1 Level from Gem',
        '+1 Level from Corruption (augmented)',
        '+1 Level from Global Modifiers (augmented)',
        '--------',
        'Corrupted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.gemLevel).toBe(2)
    })

    it('parses a Vaal Gem', () => {
      const text = [
        'Item Class: Active Skill Gems',
        'Rarity: Gem',
        'Fireball',
        '--------',
        'Vaal, Fire, Projectile, Spell, AoE',
        'Level: 20',
        '--------',
        'Requirements:',
        'Level: 70',
        'Int: 155',
        '--------',
        'Deals 1095 to 1643 Fire Damage',
        '--------',
        'Vaal Fireball',
        '--------',
        'Souls Per Use: 48',
        '--------',
        'Corrupted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.name).toBe('Vaal Fireball')
      expect(item.baseType).toBe('Vaal Fireball')
      expect(item.corrupted).toBe(true)
    })

    it('parses a Transfigured Gem', () => {
      const text = [
        'Item Class: Active Skill Gems',
        'Rarity: Gem',
        'Fireball of Conflagration',
        '--------',
        'Fire, Projectile, Spell, AoE',
        'Level: 20',
        '--------',
        'Requirements:',
        'Level: 70',
        'Int: 155',
        '--------',
        'Deals 1095 to 1643 Fire Damage',
        '--------',
        'Transfigured',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.transfigured).toBe(true)
      expect(item.name).toBe('Fireball of Conflagration')
    })

    it('sets vaalGem=true when the gem has a Vaal alt skill (Souls Per Use section)', () => {
      const text = [
        'Item Class: Skill Gems',
        'Rarity: Gem',
        'Spark of Unpredictability',
        '--------',
        'Spell, Projectile, Duration, Vaal, Lightning',
        'Level: 20 (Max)',
        '--------',
        'Deals 104 to 1983 Lightning Damage',
        '--------',
        'Vaal Spark',
        '--------',
        'Souls Per Use: 30',
        'Can Store 1 Use',
        'Soul Gain Prevention: 5 sec',
        '--------',
        'Corrupted',
        '--------',
        'Transfigured',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.name).toBe('Spark of Unpredictability')
      expect(item.baseType).toBe('Spark of Unpredictability')
      expect(item.transfigured).toBe(true)
      expect(item.vaalGem).toBe(true)
      expect(item.corrupted).toBe(true)
    })

    it('resolves a renamed Vaal half to the real gem name (Purity of Fire -> Vaal Impurity of Fire)', () => {
      // A hybrid Vaal gem is named by its non-Vaal half, with the Vaal skill heading a
      // later section. The Vaal half of Purity of Fire is "Vaal Impurity of Fire", not
      // "Vaal Purity of Fire", so the prefix rule alone names a gem that does not
      // exist and the price check returns nothing (#589).
      const text = [
        'Item Class: Skill Gems',
        'Rarity: Gem',
        'Purity of Fire',
        '--------',
        'Aura, Spell, AoE, Duration, Vaal, Fire',
        'Level: 20 (Max)',
        'Reservation: 35% Mana',
        'Cast Time: Instant',
        'Quality: +20% (augmented)',
        '--------',
        'Your aura grants +49% to Fire Resistance to you and your allies',
        '--------',
        'Vaal Impurity of Fire',
        '--------',
        'Souls Per Use: 40',
        'Can Store 1 Use',
        'Soul Gain Prevention: 0 sec',
        '--------',
        'Corrupted',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.name).toBe('Vaal Impurity of Fire')
      expect(item.baseType).toBe('Vaal Impurity of Fire')
      expect(item.vaalGem).toBe(true)
    })

    it('does not flag Vaal-related Support gems as vaalGem (regression: Vaal Temptation Support)', () => {
      // Support gems carry a "Vaal" tag because they *support* Vaal skills, but they are
      // not themselves Vaal skills -- no "Souls Per Use" mechanic, no Vaal-prefixed name
      // should be applied.
      const text = [
        'Item Class: Support Gems',
        'Rarity: Gem',
        'Vaal Temptation Support',
        '--------',
        'Exceptional, Support, Vaal',
        'Level: 1',
        '--------',
        'Supports Vaal skills.',
        '--------',
        'Using Supported Vaal Skills inflicts Vaal Temptation on you dealing 1500 Physical Damage per Second, instead of applying Soul Gain Prevention',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.name).toBe('Vaal Temptation Support')
      expect(item.baseType).toBe('Vaal Temptation Support')
      expect(item.vaalGem).toBeFalsy()
    })

    it('parses a PoE2 Skills-panel meta gem copy that has no Item Class line', () => {
      const text = [
        'Rarity: Gem',
        'Cast on Elemental Ailment',
        '--------',
        'Buff, Persistent, Trigger, Lightning, Cold, Fire, Meta',
        'Level: 18',
        'Quality: +20% (augmented)',
        'Reservation: 100 Spirit',
        '--------',
        'Requires: Level 78, 137 (unmet) Int',
        '--------',
        'Sockets: G G G G G ',
        '--------',
        'While active, gains Energy when you Freeze, Shock, or Ignite enemies, and triggers socketed spells on reaching maximum Energy.',
        '--------',
        '66% increased Energy gained',
        'Triggers all Socketed Spells and loses all Energy on reaching maximum Energy',
        '--------',
        'Support',
        '--------',
        'Has 10 maximum Energy per 0.1 seconds of base cast time of Socketed Spells',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Skill Gems')
      expect(item.name).toBe('Cast on Elemental Ailment')
      expect(item.baseType).toBe('Cast on Elemental Ailment')
      expect(item.gemLevel).toBe(18)
      expect(item.quality).toBe(20)
    })

    it('infers Support Gems for a class-less gem copy tagged Support', () => {
      const text = ['Rarity: Gem', 'Martial Tempo', '--------', 'Support, Attack', 'Level: 1'].join('\n')
      expect(parseItemText(text)!.itemClass).toBe('Support Gems')
    })

    it('still rejects a class-less copy that is not a gem', () => {
      expect(
        parseItemText(['Rarity: Rare', 'Doom Shell', 'Astral Plate', '--------', 'Item Level: 86'].join('\n')),
      ).toBeNull()
    })

    it('parses a Map with tier', () => {
      const text = [
        'Item Class: Maps',
        'Rarity: Normal',
        'Strand Map (Tier 11)',
        '--------',
        'Map Tier: 11',
        'Monster Level: 78',
        '--------',
        'Item Level: 78',
        '--------',
        'Travel to this Map by using it in a personal Map Device.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Maps')
      expect(item.mapTier).toBe(11)
      expect(item.monsterLevel).toBe(78)
    })

    it('parses a Nightmare Map base type', () => {
      const text = [
        'Item Class: Maps',
        'Rarity: Rare',
        'Torment Barrows',
        'Nightmare Map (Tier 16)',
        '--------',
        'Map Tier: 16',
        'Monster Level: 83',
        '--------',
        'Item Level: 83',
        '--------',
        '+35% Monster Life',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.baseType).toBe('Nightmare Map (Tier 16)')
      expect(item.mapTier).toBe(16)
    })

    it('normalizes DivinationCard to Divination Cards', () => {
      const text = [
        'Item Class: DivinationCard',
        'Rarity: Normal',
        'The Doctor',
        '--------',
        'Stack Size: 1/8',
        '--------',
        'Headhunter',
        '--------',
        'A very expensive card.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Divination Cards')
      expect(item.name).toBe('The Doctor')
      expect(item.stackSize).toBe(1)
    })

    it("parses a Facetor's Lens stored experience grouped with commas", () => {
      const text = [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        "Facetor's Lens",
        '--------',
        'Stack Size: 1/10',
        '--------',
        'Stored Experience: 999,627,082',
        '--------',
        'Adds stored experience to a gem, up to its maximum level.',
      ].join('\n')

      expect(parseItemText(text)!.storedExperience).toBe(999627082)
    })

    it.each([
      ['plain spaces', '750 000 000'],
      ['non-breaking spaces', '750\u00A0000\u00A0000'],
      ['narrow non-breaking spaces', '750\u202F000\u202F000'],
      ['periods', '750.000.000'],
    ])('parses stored experience grouped with %s (#539)', (_label, grouped) => {
      // GGG groups large numbers per client language. A space-grouped lens used to
      // parse as 750 because only commas were stripped.
      const text = [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        "Facetor's Lens",
        '--------',
        `Stored Experience: ${grouped}`,
        '--------',
        'Adds stored experience to a gem, up to its maximum level.',
      ].join('\n')

      expect(parseItemText(text)!.storedExperience).toBe(750000000)
    })

    it('parses a space-grouped stack size (#539)', () => {
      const text = [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        'Chaos Orb',
        '--------',
        'Stack Size: 3 500/5 000',
        '--------',
        'Reforges the properties of an item',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.stackSize).toBe(3500)
      expect(item.maxStackSize).toBe(5000)
    })

    it('defaults areaLevel to the endgame level for currency with no item level', () => {
      const text = [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        'Chromatic Orb',
        '--------',
        'Stack Size: 1/20',
        '--------',
        'Reforges the colour of sockets on an item',
        '--------',
        'Right click this item then left click a socketed item to apply it.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Stackable Currency')
      expect(item.itemLevel).toBe(0)
      // No item level and no known zone: fall back to endgame so AreaLevel-gated
      // leveling rules don't win for bulk currency inspected in stash/town.
      expect(item.areaLevel).toBe(endgameAreaLevel(getPoeVersion()))
    })

    it('bumps low-itemLevel gear up to the endgame baseline', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Gloom Knuckle',
        'Iron Ring',
        '--------',
        'Item Level: 75',
        '--------',
        'Adds 3 to 7 Physical Damage to Attacks',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemLevel).toBe(75)
      expect(item.areaLevel).toBe(endgameAreaLevel(getPoeVersion()))
    })

    it('preserves itemLevel for gear dropped above the endgame baseline', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Gloom Knuckle',
        'Iron Ring',
        '--------',
        'Item Level: 84',
        '--------',
        'Adds 3 to 7 Physical Damage to Attacks',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemLevel).toBe(84)
      expect(item.areaLevel).toBe(84)
    })

    it('extracts a charm prefix that is a bare-integer mod (single affix, no %/sign)', () => {
      const text = [
        'Item Class: Charms',
        'Rarity: Magic',
        'Drizzling Dousing Charm',
        '--------',
        'Lasts 3 Seconds',
        'Consumes 30 of 40 Charges on use',
        'Currently has 40 Charges',
        'Grants Immunity to Ignite',
        '--------',
        'Requires: Level 32 (unmet)',
        '--------',
        'Item Level: 37',
        '--------',
        'Used when you become Ignited (implicit)',
        '--------',
        'Recover 17 Mana when Used',
        '--------',
        'Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Charms')
      // The bare-integer affix must be captured, and the intrinsic state block must not.
      expect(item.explicits).toContain('Recover 17 Mana when Used')
      expect(item.explicits).not.toContain('Lasts 3 Seconds')
      expect(item.explicits).not.toContain('Currently has 40 Charges')
    })

    it('extracts both charm affixes when one carries a % (regression guard)', () => {
      const text = [
        'Item Class: Charms',
        'Rarity: Magic',
        'Mistbound Antidote Charm of the Practitioner',
        '--------',
        'Lasts 3 Seconds',
        'Consumes 16 (augmented) of 40 Charges on use',
        'Currently has 40 Charges',
        'Grants Immunity to Poison',
        '--------',
        'Requires: Level 24 (unmet)',
        '--------',
        'Item Level: 26',
        '--------',
        'Used when you become Poisoned (implicit)',
        '--------',
        'Recover 59 Mana when Used',
        '19% reduced Charges per use',
        '--------',
        'Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain('Recover 59 Mana when Used')
      expect(item.explicits).toContain('19% reduced Charges per use')
    })

    it('offers a "\\n"-joined candidate for a basic-copy mod that wraps across two lines', () => {
      // A basic (Ctrl+C) copy has no advanced-mod headers to group a mod's wrapped
      // lines, so the joined candidate must be synthesized here instead -- otherwise
      // only the two junk half-lines reach the matcher and the real stat never matches.
      const text = [
        'Item Class: Jewels',
        'Rarity: Unique',
        "Watcher's Eye",
        'Prismatic Jewel',
        '--------',
        'Limited to: 1',
        '--------',
        'Item Level: 85',
        '--------',
        '4% increased maximum Life',
        '6% increased maximum Energy Shield',
        '4% increased maximum Mana',
        '19% of Damage taken while affected by Clarity Recouped as Mana',
        '15% of Fire and Cold Damage taken as Lightning Damage while',
        'affected by Purity of Lightning',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain(
        '15% of Fire and Cold Damage taken as Lightning Damage while\naffected by Purity of Lightning',
      )
      expect(item.explicits).toContain('4% increased maximum Life')
      expect(item.explicits).toContain('6% increased maximum Energy Shield')
      expect(item.explicits).toContain('4% increased maximum Mana')
      expect(item.explicits).toContain('19% of Damage taken while affected by Clarity Recouped as Mana')
      expect(item.explicits).not.toContain('4% increased maximum Life\n6% increased maximum Energy Shield')
    })

    it('joins a wrapped mod whose continuation starts with a capital (#527)', () => {
      // Kitava's Thirst wraps before "Upfront", so the lowercase-continuation tell
      // doesn't fire. The first half ends on a dangling "an" instead. Without the
      // join, the trailing half matched the WRONG twin (the Mana stat id) with no
      // value, and the real Life mod never reached the search at all.
      const text = [
        'Item Class: Helmets',
        'Rarity: Unique',
        "Foulborn Kitava's Thirst",
        'Zealot Helmet',
        '--------',
        'Item Level: 84',
        '--------',
        '50% chance to Trigger Socketed Spells when you Spend at least 200 Life on an',
        'Upfront Cost to Use or Trigger a Skill, with a 0.1 second Cooldown',
        '15% reduced Cast Speed',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain(
        '50% chance to Trigger Socketed Spells when you Spend at least 200 Life on an\nUpfront Cost to Use or Trigger a Skill, with a 0.1 second Cooldown',
      )
      expect(item.explicits).toContain('15% reduced Cast Speed')
      // "...Cooldown" is not a dangling tail, so the next mod is not swept into a join.
      expect(item.explicits).not.toContain(
        'Upfront Cost to Use or Trigger a Skill, with a 0.1 second Cooldown\n15% reduced Cast Speed',
      )
    })

    it('parses a PoE2 Waystone property block and monster affixes', () => {
      const text = [
        'Item Class: Waystones',
        'Rarity: Rare',
        'Ghost Frontier',
        'Waystone (Tier 15)',
        '--------',
        'Revives Available: 1 (augmented)',
        'Item Rarity: +60% (augmented)',
        'Pack Size: +16% (augmented)',
        'Waystone Drop Chance: +80% (augmented)',
        '--------',
        'Item Level: 82',
        '--------',
        '{ Prefix Modifier "Frostbitten" (Tier: 1) }',
        'Monsters deal 29(15-19)% of Damage as Extra Cold',
        '{ Suffix Modifier "of Drought" (Tier: 1) }',
        'Players gain 35(35-30)% reduced Flask Charges',
        '--------',
        'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Waystones')
      expect(item.mapTier).toBe(15)
      expect(item.mapRarity).toBe(60)
      expect(item.mapPackSize).toBe(16) // "Pack Size:" label, not "Monster Pack Size:"
      expect(item.mapRevives).toBe(1)
      expect(item.mapDropChance).toBe(80)
      expect(item.mapQuantity).toBeUndefined() // PoE2 waystones have no Item Quantity line
      // Monster affixes still flow through as explicits.
      expect(item.explicits).toContain('Monsters deal 29% of Damage as Extra Cold')
    })

    it('parses a PoE2 Waystone with new Monster Effectiveness / Monster Rarity labels', () => {
      const text = [
        'Item Class: Waystones',
        'Rarity: Rare',
        'Blighted Passage',
        'Waystone (Tier 12)',
        '--------',
        'Revives Available: 2',
        'Item Rarity: +45% (augmented)',
        'Pack Size: +14% (augmented)',
        'Monster Effectiveness: +28% (augmented)',
        'Monster Rarity: +15% (augmented)',
        '--------',
        'Item Level: 79',
        '--------',
        'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.mapMagicMonsters).toBe(28)
      expect(item.mapRareMonsters).toBe(15)
    })

    it('parses a Flask', () => {
      const text = [
        // Real PoE1 clipboards split the flask family: Life/Mana/Hybrid/Utility
        // Flasks. Bare "Flasks" never appears in a modern copy.
        'Item Class: Life Flasks',
        'Rarity: Magic',
        "Chemist's Divine Life Flask of Staunching",
        '--------',
        'Quality: +10%',
        '--------',
        'Requirements:',
        'Level: 60',
        '--------',
        'Item Level: 73',
        '--------',
        'Recovers 2400 Life over 7.00 Seconds',
        '--------',
        '25% reduced Charges per use',
        'Immunity to Bleeding during Effect',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.itemClass).toBe('Life Flasks')
      expect(item.quality).toBe(10)
    })

    it('parses an Expedition Logbook with factions and bosses', () => {
      const text = [
        'Item Class: Expedition Logbooks',
        'Rarity: Normal',
        'Expedition Logbook',
        '--------',
        'Area Level: 81',
        '--------',
        'Item Level: 81',
        '--------',
        'Knights of the Sun',
        '--------',
        'Area contains Medved, Feller of Heroes (implicit)',
        '--------',
        'Right click this item then left click on a location on your Atlas to visit that location.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.logbookFactions).toEqual(['knights'])
      expect(item.logbookBosses).toEqual(['Medved, Feller of Heroes'])
    })

    it('parses weapon physical damage with thousands-separator commas', () => {
      const text = [
        'Item Class: Crossbows',
        'Rarity: Rare',
        'Victory Core',
        'Desolate Crossbow',
        '--------',
        'Quality: +20% (augmented)',
        'Physical Damage: 425-1,148 (augmented)',
        'Critical Hit Chance: 5.00%',
        'Attacks per Second: 2.00 (augmented)',
        'Reload Time: 0.64 (augmented)',
        '--------',
        'Item Level: 82',
        '--------',
        '76% increased Physical Damage',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.physDamageMin).toBe(425)
      expect(item.physDamageMax).toBe(1148)
    })

    it.each([
      ['commas', ','],
      ['plain spaces', ' '],
      ['non-breaking spaces', '\u00A0'],
      ['narrow non-breaking spaces', '\u202F'],
      ['periods', '.'],
    ])('parses weapon damage and defences over 999 grouped with %s', (_label, sep) => {
      const text = [
        'Item Class: Two Hand Maces',
        'Rarity: Unique',
        'The Hammer of Faith',
        'Giant Maul',
        '--------',
        'Quality: +30% (augmented)',
        `Physical Damage: 677-1${sep}016 (augmented)`,
        `Elemental Damage: 1-20 (augmented), 500-1${sep}500 (augmented)`,
        `Chaos Damage: 1${sep}000-2${sep}000 (augmented)`,
        `Armour: 1${sep}234 (augmented)`,
        'Critical Hit Chance: 5.00%',
        'Attacks per Second: 0.90 (augmented)',
        '--------',
        'Item Level: 79',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.physDamageMin).toBe(677)
      expect(item.physDamageMax).toBe(1016)
      expect(item.eleDamageAvg).toBe(1010.5)
      expect(item.chaosDamageAvg).toBe(1500)
      expect(item.armour).toBe(1234)
      expect(item.attacksPerSecond).toBe(0.9)
    })

    it('sums PoE2 per-color elemental damage lines into eleDamageAvg', () => {
      const text = [
        'Item Class: Spears',
        'Rarity: Rare',
        'Sol Edge',
        'Branched Spear',
        '--------',
        'Quality: +20% (augmented)',
        'Physical Damage: 65-188 (augmented)',
        'Fire Damage: 15-26 (fire)',
        'Lightning Damage: 5-89 (lightning)',
        'Critical Hit Chance: 5.00%',
        'Attacks per Second: 1.72 (augmented)',
        '--------',
        'Item Level: 55',
        '--------',
        '47% increased Physical Damage',
      ].join('\n')

      const item = parseItemText(text)!
      // (15+26)/2 + (5+89)/2 = 20.5 + 47 = 67.5
      expect(item.eleDamageAvg).toBe(67.5)
    })

    it('parses the PoE2 "Critical Hit Chance" label into critChance', () => {
      const text = [
        'Item Class: Spears',
        'Rarity: Rare',
        'Sol Edge',
        'Branched Spear',
        '--------',
        'Quality: +20% (augmented)',
        'Physical Damage: 65-188 (augmented)',
        'Critical Hit Chance: 6.30%',
        'Attacks per Second: 1.72 (augmented)',
        '--------',
        'Item Level: 55',
        '--------',
        '47% increased Physical Damage',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.critChance).toBe(6.3)
    })

    it('parses the combined PoE1 Elemental Damage line with multiple colors', () => {
      const text = [
        'Item Class: Bows',
        'Rarity: Rare',
        'Doom Thirst',
        'Spine Bow',
        '--------',
        'Physical Damage: 50-100',
        'Elemental Damage: 1-20, 5-89',
        'Attacks per Second: 1.40',
        '--------',
        'Item Level: 80',
        '--------',
        '10% increased Physical Damage',
      ].join('\n')

      const item = parseItemText(text)!
      // (1+20)/2 + (5+89)/2 = 10.5 + 47 = 57.5
      expect(item.eleDamageAvg).toBe(57.5)
    })
  })

  // ---------------------------------------------------------------------------
  // PoE1 3.30 item text
  // ---------------------------------------------------------------------------

  describe('3.30 item text', () => {
    // Copy text of a Standard listing after 3.30: map mods now roll "Atlas Drops",
    // and the old "Item Quantity" line is left carrying only the quality bonus.
    it('reads Atlas Drops separately from the quality-only Item Quantity line', () => {
      const text = [
        'Item Class: Maps',
        'Rarity: Rare',
        'Evil Reaches',
        'Map (Tier 16)',
        '--------',
        'Item Quantity: +20% (augmented)',
        'Atlas Drops: +65% (augmented)',
        'Item Rarity: +39% (augmented)',
        'Monster Pack Size: +25% (augmented)',
        'Quality (Quantity): +20% (augmented)',
        '--------',
        'Item Level: 84',
        '--------',
        'Monsters reflect 18% of Elemental Damage',
      ].join('\n')

      const item = parseItemText(text)!

      expect(item.mapDropChance).toBe(65)
      expect(item.mapQuantity).toBe(20)
      expect(item.mapRarity).toBe(39)
      expect(item.mapPackSize).toBe(25)
    })

    // #668: 3.30 replaced Scarabs with Threads, so the map property line now reads
    // "More Threads:". Trade still indexes it on pseudo_map_more_scarab_drops.
    it('reads More Threads as the map scarab/thread drop property (#668)', () => {
      const text = [
        'Item Class: Maps',
        'Rarity: Rare',
        'Dream Path',
        'Map (Tier 16)',
        '--------',
        'Atlas Drops: +72% (augmented)',
        'Item Rarity: +50% (augmented)',
        'Monster Pack Size: +29% (augmented)',
        'More Threads: +148% (augmented)',
        'More Currency: +45% (augmented)',
        '--------',
        'Item Level: 84',
        '--------',
        'Monster Level: 83',
        '--------',
        "Area is Influenced by the Originator's Memories (implicit)",
      ].join('\n')

      const item = parseItemText(text)!

      expect(item.mapMoreScarabs).toBe(148)
      expect(item.mapMoreCurrency).toBe(45)
    })

    it('still reads the pre-3.30 More Scarabs line', () => {
      const text = [
        'Item Class: Maps',
        'Rarity: Rare',
        'Dream Path',
        'Map (Tier 16)',
        '--------',
        'More Scarabs: +40% (augmented)',
        '--------',
        'Item Level: 84',
      ].join('\n')

      expect(parseItemText(text)!.mapMoreScarabs).toBe(40)
    })

    // 3.30 prints a zero-width space (U+200B) in front of keyworded effect names.
    // The trade stat text has none, so a line that keeps it matches nothing.
    it('drops the zero-width space printed before keyworded effect names', () => {
      const zwsp = String.fromCharCode(0x200b)
      const text = [
        'Item Class: Body Armours',
        'Rarity: Unique',
        'Test Vessel',
        'Sacrificial Garb',
        '--------',
        'Item Level: 84',
        '--------',
        `Grants Level 15 ${zwsp}Blood Offering`,
        `Socketed Gems are Supported by Level 30 ${zwsp}Generosity Support`,
        '+62 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!

      expect(item.explicits).toContain('Grants Level 15 Blood Offering')
      expect(item.explicits).toContain('Socketed Gems are Supported by Level 30 Generosity Support')
      expect(JSON.stringify(item)).not.toContain(zwsp)
    })
  })

  // ---------------------------------------------------------------------------
  // Charts (PoE1 Allflame league)
  // ---------------------------------------------------------------------------

  describe('charts', () => {
    const chartText = (withAdvancedMods: boolean) =>
      [
        'Item Class: Chart',
        'Rarity: Magic',
        'Fecund Coral Forest Chart',
        '--------',
        'Sea Pillars',
        'Area Level: 57',
        'Item Quantity: +20% (augmented)',
        '--------',
        'Item Level: 57',
        '--------',
        ...(withAdvancedMods ? ['{ Implicit Modifier }'] : []),
        'Voyage Modifier will be revealed once Charted',
        '--------',
        'Chart Shape: Straight',
        '--------',
        ...(withAdvancedMods
          ? ['{ Prefix Modifier "Fecund" (Tier: 4) - Life }', '15(10-19)% more Monster Life']
          : ['15% more Monster Life']),
        '--------',
        'Take this item to Valerie aboard the Sovereign to Chart this area.',
      ].join('\n')

    it('parses the zone name, shape and quantity from an advanced copy', () => {
      const item = parseItemText(chartText(true))!

      expect(item.itemClass).toBe('Chart')
      expect(item.chartZone).toBe('Sea Pillars')
      expect(item.chartShape).toBe('Straight')
      expect(item.monsterLevel).toBe(57)
      expect(item.mapQuantity).toBe(20)
      expect(item.baseType).toBe('Coral Forest Chart')
    })

    it('parses the zone name and shape from a basic copy', () => {
      const item = parseItemText(chartText(false))!

      expect(item.chartZone).toBe('Sea Pillars')
      expect(item.chartShape).toBe('Straight')
    })

    it('leaves chartZone undefined when the zone line is missing', () => {
      const text = [
        'Item Class: Chart',
        'Rarity: Normal',
        'Coral Forest Chart',
        '--------',
        'Area Level: 57',
        '--------',
        'Item Level: 57',
      ].join('\n')

      const item = parseItemText(text)!

      expect(item.chartZone).toBeUndefined()
      expect(item.monsterLevel).toBe(57)
    })

    it('does not read a zone off a non-chart item with an area level', () => {
      const text = [
        'Item Class: Expedition Logbooks',
        'Rarity: Normal',
        'Expedition Logbook',
        '--------',
        'Area Level: 81',
        '--------',
        'Item Level: 81',
        '--------',
        'Knights of the Sun',
      ].join('\n')

      const item = parseItemText(text)!

      expect(item.chartZone).toBeUndefined()
      expect(item.chartShape).toBeUndefined()
    })

    it('strips the magic prefix on a basic copy using the static base list', () => {
      const item = parseItemText(chartText(false))!

      expect(item.baseType).toBe('Coral Forest Chart')
      expect(item.width).toBe(1)
      expect(item.height).toBe(1)
    })
  })

  // ---------------------------------------------------------------------------
  // Scrying Orbs (PoE1)
  // ---------------------------------------------------------------------------

  describe('scrying orbs', () => {
    const scryingOrbText = (area: string) =>
      [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        'Scrying Orb',
        '--------',
        `Map Area: ${area}`,
        '--------',
        'Scries a Map on your Atlas',
        '--------',
        'Right click on this item then left click a Map on your Atlas.',
      ].join('\n')

    it('parses the bound map area', () => {
      const item = parseItemText(scryingOrbText('Dunes'))!

      expect(item.itemClass).toBe('Stackable Currency')
      expect(item.baseType).toBe('Scrying Orb')
      expect(item.scryingArea).toBe('Dunes')
    })

    it('keeps a multi-word area intact', () => {
      expect(parseItemText(scryingOrbText('Sunken City'))!.scryingArea).toBe('Sunken City')
    })

    it('leaves the area line out of the mod list', () => {
      const item = parseItemText(scryingOrbText('Dunes'))!

      expect(item.explicits ?? []).not.toContain('Map Area: Dunes')
    })

    it('leaves scryingArea undefined on another currency', () => {
      const text = [
        'Item Class: Stackable Currency',
        'Rarity: Currency',
        'Chaos Orb',
        '--------',
        'Stack Size: 12/20',
        '--------',
        'Reforges a rare item with new random modifiers',
      ].join('\n')

      expect(parseItemText(text)!.scryingArea).toBeUndefined()
    })
  })

  // ---------------------------------------------------------------------------
  // Mercenary Warrants (PoE1)
  // ---------------------------------------------------------------------------

  describe('mercenary warrants', () => {
    const warrantText = (build: string, level = 83) =>
      [
        'Item Class: Map Fragments',
        'Rarity: Normal',
        'Mercenary Warrant',
        '--------',
        'Saxon, the Azadin Seafarer',
        '--------',
        `Build: ${build}`,
        `Mercenary Level: ${level}`,
        '--------',
        'Right click this item to view Mercenary details.',
        'Can be used in a personal Map Device alongside a Map to have this previously fought Mercenary reappear in the area for a rematch.',
      ].join('\n')

    it('parses the build and the mercenary level', () => {
      const item = parseItemText(warrantText('Mysterious Diver'))!

      expect(item.itemClass).toBe('Map Fragments')
      expect(item.baseType).toBe('Mercenary Warrant')
      expect(item.mercenaryBuild).toBe('Mysterious Diver')
      expect(item.mercenaryLevel).toBe(83)
    })

    it('keeps the Infamous prefix, which is its own trade type', () => {
      expect(parseItemText(warrantText('Infamous Mysterious Diver'))!.mercenaryBuild).toBe('Infamous Mysterious Diver')
    })

    it('parses a below-cap mercenary level', () => {
      expect(parseItemText(warrantText('Sniper', 68))!.mercenaryLevel).toBe(68)
    })

    it('leaves the build, level and mercenary name out of the mod list', () => {
      const explicits = parseItemText(warrantText('Mysterious Diver'))!.explicits ?? []

      expect(explicits).not.toContain('Build: Mysterious Diver')
      expect(explicits).not.toContain('Mercenary Level: 83')
      expect(explicits).not.toContain('Saxon, the Azadin Seafarer')
    })

    it('leaves both fields undefined on another map fragment', () => {
      const text = [
        'Item Class: Map Fragments',
        'Rarity: Normal',
        'Sacrifice at Dusk',
        '--------',
        'Only the unworthy shall be sacrificed.',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.mercenaryBuild).toBeUndefined()
      expect(item.mercenaryLevel).toBeUndefined()
      expect(item.mercenarySkills).toBeUndefined()
    })

    // A real level-83 Bladecaster, copied in-game after 3.27 made warrants
    // Ctrl+C-able. Every skill and support here resolves to a live
    // mercenary.skill_* / mercenary.support_* trade stat id.
    const KRIMON = [
      'Item Class: Map Fragments',
      'Rarity: Normal',
      'Mercenary Warrant',
      '--------',
      'Krimon Howl-scream',
      '--------',
      'Build: Bladecaster',
      'Mercenary Level: 83',
      '--------',
      'Clutches of the Damned',
      '--------',
      'Bloody Warp',
      'Critical Chance (Tier: 2)',
      'Cooldown Recovery (Tier: 2)',
      '--------',
      'Bladefall of Trarthus',
      'Greater Concentrated Effect (Tier: 3)',
      'Brutality (Tier: 2)',
      '--------',
      'Grace',
      '--------',
      'Right click this item to view Mercenary details.',
      'Can be used in a personal Map Device alongside a Map to have this previously fought Mercenary reappear in the area for a rematch.',
    ].join('\n')

    it('parses each skill block with its supports, in clipboard order', () => {
      expect(parseItemText(KRIMON)!.mercenarySkills).toEqual([
        { name: 'Clutches of the Damned', supports: [] },
        { name: 'Bloody Warp', supports: ['Critical Chance (Tier: 2)', 'Cooldown Recovery (Tier: 2)'] },
        {
          name: 'Bladefall of Trarthus',
          supports: ['Greater Concentrated Effect (Tier: 3)', 'Brutality (Tier: 2)'],
        },
        { name: 'Grace', supports: [] },
      ])
    })

    it('keeps the skill blocks out of the mod list', () => {
      const item = parseItemText(KRIMON)!

      expect(item.explicits ?? []).toEqual([])
      expect(item.implicits ?? []).toEqual([])
    })

    it('stops at the description, so a trade note is never read as a skill', () => {
      const withNote = `${KRIMON}\n--------\nNote: ~b/o 5 divine`
      const names = parseItemText(withNote)!.mercenarySkills!.map((s) => s.name)

      expect(names).toEqual(['Clutches of the Damned', 'Bloody Warp', 'Bladefall of Trarthus', 'Grace'])
    })

    it('leaves the field undefined on a warrant printed without skill blocks', () => {
      expect(parseItemText(warrantText('Mysterious Diver'))!.mercenarySkills).toBeUndefined()
    })
  })

  // ---------------------------------------------------------------------------
  // Flags
  // ---------------------------------------------------------------------------

  describe('flags', () => {
    const makeRing = (extraLines: string[]) =>
      [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+42 to maximum Life',
        ...extraLines,
      ].join('\n')

    it('detects Corrupted flag', () => {
      const item = parseItemText(makeRing(['--------', 'Corrupted']))!
      expect(item.corrupted).toBe(true)
    })

    it('detects Twice Corrupted as twiceCorrupted and corrupted', () => {
      const item = parseItemText(makeRing(['--------', 'Twice Corrupted']))!
      expect(item.twiceCorrupted).toBe(true)
      expect(item.corrupted).toBe(true)
    })

    it('a plain Corrupted item is not twiceCorrupted', () => {
      const item = parseItemText(makeRing(['--------', 'Corrupted']))!
      expect(item.corrupted).toBe(true)
      expect(item.twiceCorrupted).toBeFalsy()
    })

    it('does not flag an uncorrupted PoE2 Headhunter (2 natural belt implicits) as corrupted', () => {
      const text = [
        'Item Class: Belts',
        'Rarity: Unique',
        'Headhunter',
        'Heavy Belt',
        '--------',
        'Requires: Level 50',
        '--------',
        'Item Level: 64',
        '--------',
        '{ Implicit Modifier }',
        '27(20-30)% increased Stun Threshold',
        '{ Implicit Modifier — Charm }',
        'Has 2(1-3) Charm Slots',
        '--------',
        '{ Unique Modifier — Attribute }',
        '+39(20-40) to Strength',
        '{ Unique Modifier — Life }',
        '+46(40-60) to maximum Life',
        '{ Unique Modifier }',
        'When you kill a Rare monster, you gain its Modifiers for 60 seconds',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.corrupted).toBe(false)
      expect(item.twiceCorrupted).toBeFalsy()
      expect(item.hasVaalUniqueMod).toBeFalsy()
    })

    it('detects a Vaal Unique modifier annotation as hasVaalUniqueMod', () => {
      const item = parseItemText(makeRing(['--------', '{ Vaal Unique Modifier — Attribute }', '+10 to Strength']))!
      expect(item.hasVaalUniqueMod).toBe(true)
    })

    it('a plain unique mod is not a vaal unique mod', () => {
      const item = parseItemText(makeRing(['--------', '{ Unique Modifier }', '+10 to Strength']))!
      expect(item.hasVaalUniqueMod).toBeFalsy()
    })

    it('detects Mirrored flag', () => {
      const item = parseItemText(makeRing(['--------', 'Mirrored']))!
      expect(item.mirrored).toBe(true)
    })

    it('detects a vestigial unique via the base-type prefix and strips it', () => {
      // Vestigial items (3.27 Legion) carry the mechanic as a "Vestigial " base-type
      // prefix -- there is no marker line. The prefix is display-only: the real base
      // type (what the trade API's baseType field expects) has no prefix.
      const text = [
        'Item Class: Body Armours',
        'Rarity: Unique',
        'Tabula Rasa',
        'Vestigial Simple Robe',
        '--------',
        'Requirements:',
        'Level: 14',
        '--------',
        'Sockets: W-W-W-W-W-W',
        '--------',
        'Item Level: 83',
        '--------',
        '{ Vestigial Implicit Modifier }',
        '20% of Physical Damage taken as Fire Damage',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.vestigial).toBe(true)
      expect(item.baseType).toBe('Simple Robe')
      expect(item.name).toBe('Tabula Rasa')
    })

    it('detects a vestigial rare via the base-type prefix and strips it', () => {
      const text = [
        'Item Class: Boots',
        'Rarity: Rare',
        'Storm Knuckle',
        'Vestigial Dragonscale Boots',
        '--------',
        'Item Level: 83',
        '--------',
        '+30 to Strength',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.vestigial).toBe(true)
      expect(item.baseType).toBe('Dragonscale Boots')
    })

    it('an unidentified vestigial item has no separate name line -- name === baseType with the prefix stripped', () => {
      // Unid items only have one line under the header (the base type), so the
      // parser sets name == the raw base line. trade.ts keys the unid-unique
      // search off name === baseType, so both must have the prefix stripped.
      const text = [
        'Item Class: Body Armours',
        'Rarity: Unique',
        'Vestigial Simple Robe',
        '--------',
        'Unidentified',
        '--------',
        'Item Level: 83',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.vestigial).toBe(true)
      expect(item.name).toBe('Simple Robe')
      expect(item.baseType).toBe('Simple Robe')
    })

    it('a normal item is not vestigial', () => {
      const item = parseItemText(makeRing([]))!
      expect(item.vestigial).toBe(false)
    })

    it('detects the PoE2 Sanctified marker line (#597)', () => {
      const item = parseItemText(makeRing(['--------', 'Sanctified']))!
      expect(item.sanctified).toBe(true)
    })

    it('a plain item is not sanctified, and a Sanctified base-type line does not trip the flag', () => {
      // "Sanctified Staff" is a real PoE2 base type -- the marker check must be an
      // exact line match, not a substring/prefix test.
      const plain = parseItemText(makeRing([]))!
      expect(plain.sanctified).toBe(false)
      const text = [
        'Item Class: Staves',
        'Rarity: Rare',
        'Storm Call',
        'Sanctified Staff',
        '--------',
        'Item Level: 80',
        '--------',
        '+30 to Strength',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.sanctified).toBe(false)
      expect(item.explicits).toContain('+30 to Strength')
    })

    it('the Sanctified section is not swallowed into explicit mods', () => {
      const item = parseItemText(makeRing(['--------', '+30 to Strength', '--------', 'Sanctified']))!
      expect(item.sanctified).toBe(true)
      expect(item.explicits).toContain('+30 to Strength')
      expect(item.explicits).not.toContain('Sanctified')
    })

    it('detects a foulborn unique via the name prefix and does NOT strip it (#532)', () => {
      // Unlike vestigial, the Foulborn prefix stays on `name` -- trade.ts strips it
      // at query time instead, since poe.ninja/the clipboard need the full name.
      const text = [
        'Item Class: Belts',
        'Rarity: Unique',
        'Foulborn Headhunter',
        'Heavy Belt',
        '--------',
        'Requires: Level 50',
        '--------',
        'Item Level: 64',
        '--------',
        '{ Unique Modifier }',
        'When you kill a Rare monster, you gain its Modifiers for 60 seconds',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.foulborn).toBe(true)
      expect(item.name).toBe('Foulborn Headhunter')
    })

    it('a plain unique is not foulborn', () => {
      const text = [
        'Item Class: Belts',
        'Rarity: Unique',
        'Headhunter',
        'Heavy Belt',
        '--------',
        'Requires: Level 50',
        '--------',
        'Item Level: 64',
        '--------',
        '{ Unique Modifier }',
        'When you kill a Rare monster, you gain its Modifiers for 60 seconds',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.foulborn).toBeFalsy()
    })

    it('detects Fractured flag via (fractured) suffix', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+42 to maximum Life (fractured)',
        '+31% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.fractured).toBe(true)
    })

    it('detects Synthesised flag from base type prefix', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Synthesised Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '+27% to Fire Resistance (implicit)',
        '--------',
        '+42 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.synthesised).toBe(true)
      // Synthesised prefix should be stripped from baseType
      expect(item.baseType).toBe('Ruby Ring')
    })

    it('detects Identified items (no Unidentified line)', () => {
      const item = parseItemText(makeRing([]))!
      expect(item.identified).toBe(true)
    })

    it('detects Unidentified items', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        'Unidentified',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.identified).toBe(false)
      expect(item.unidentifiedItemTier).toBeUndefined()
    })

    it('detects PoE2 unidentified item with tier and extracts tier number', () => {
      const text = [
        'Item Class: Crossbows',
        'Rarity: Magic',
        'Trarthan Cannon',
        '--------',
        'Physical Damage: 58-134',
        'Critical Hit Chance: 5.00%',
        'Attacks per Second: 1.40',
        '--------',
        'Requires: 114 (unmet) Str, 63 (unmet) Dex',
        '--------',
        'Item Level: 69',
        '--------',
        '{ Implicit Modifier }',
        'Cannot load or fire Ammunition — Unscalable Value',
        '--------',
        'Unidentified (Tier 4)',
        '--------',
        'Note: ~b/o 1 exalted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.identified).toBe(false)
      expect(item.unidentifiedItemTier).toBe(4)
    })
  })

  // ---------------------------------------------------------------------------
  // Advanced mods (advanced copy format)
  // ---------------------------------------------------------------------------

  describe('advanced mods', () => {
    it('parses { Prefix Modifier } headers', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Requirements:',
        'Level: 48',
        '--------',
        'Item Level: 75',
        '--------',
        '{ Implicit Modifier -- Fire }',
        '+27% to Fire Resistance',
        '--------',
        '{ Prefix Modifier "Athlete\'s" (Tier: 3) -- Life }',
        '+42 to maximum Life',
        '{ Suffix Modifier "of the Furnace" (Tier: 2) -- Fire, Elemental, Resistance }',
        '+31% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.advancedMods).toBeDefined()
      expect(item.advancedMods?.length).toBe(3)
      expect(item.advancedMods?.[0].type).toBe('implicit')
      expect(item.advancedMods?.[1].type).toBe('prefix')
      expect(item.advancedMods?.[1].name).toBe("Athlete's")
      expect(item.advancedMods?.[1].tier).toBe(3)
      expect(item.advancedMods?.[1].tags).toEqual(['Life'])
      expect(item.advancedMods?.[2].type).toBe('suffix')
      expect(item.advancedMods?.[2].name).toBe('of the Furnace')
    })

    it('parses a { Desecrated Prefix Modifier } as its own mod (does not merge into the previous affix)', () => {
      const text = [
        'Item Class: Spears',
        'Rarity: Rare',
        'Hypnotic Edge',
        'Jagged Spear',
        '--------',
        'Item Level: 65',
        '--------',
        '{ Prefix Modifier "Tempered" (Tier: 2) -- Damage, Physical, Attack }',
        'Adds 21(21-31) to 48(36-53) Physical Damage',
        '{ Desecrated Prefix Modifier "Wicked" (Tier: 6) -- Damage, Physical, Attack }',
        '75(65-84)% increased Physical Damage',
        '{ Suffix Modifier "of Calamity" (Tier: 3) -- Attack, Critical }',
        '+3.45(3.11-3.8)% to Critical Hit Chance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.advancedMods?.length).toBe(3)
      expect(item.advancedMods?.[1].name).toBe('Wicked')
      expect(item.advancedMods?.[1].type).toBe('prefix')
      // The two phys mods must stay separate -- no merged "Adds ... \n75% increased ..." line
      expect(item.explicits).toContain('Adds 21 to 48 Physical Damage')
      expect(item.explicits).toContain('75% increased Physical Damage')
      expect(item.explicits.some((e) => e.includes('Adds 21 to 48 Physical Damage') && e.includes('increased'))).toBe(
        false,
      )
    })

    it('treats an unknown qualifier as a header (does not merge the next affix)', () => {
      // Header detection is generic: any "{ <words> Prefix/Suffix Modifier ... }" registers,
      // so a future GGG-added qualifier we have never seen still splits mods correctly.
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Prefix Modifier "Athlete\'s" (Tier: 3) -- Life }',
        '+42 to maximum Life',
        '{ Gilded Prefix Modifier "Imaginary" (Tier: 1) -- Defences }',
        '+200 to Armour',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.advancedMods?.length).toBe(2)
      expect(item.advancedMods?.[1].name).toBe('Imaginary')
      expect(item.explicits).toContain('+42 to maximum Life')
      expect(item.explicits).toContain('+200 to Armour')
      expect(item.explicits.some((e) => e.includes('maximum Life') && e.includes('Armour'))).toBe(false)
    })

    it('strips roll ranges from mod text', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Prefix Modifier "Hummingbird\'s" (Tier: 1) -- Defences, Evasion }',
        '41(39-42)% increased Evasion and Energy Shield',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.advancedMods).toBeDefined()
      // The stripped version in explicits
      expect(item.explicits).toContain('41% increased Evasion and Energy Shield')
      // The raw range data in advancedMods
      expect(item.advancedMods?.[0].ranges).toEqual([{ value: 41, min: 39, max: 42 }])
    })

    it('parses a corruption-overrolled single-value annotation as min === max', () => {
      // An over-rolled fixed unique mod shows the base value as a single number in
      // parens ("85(75)%"), not a range. It must still produce a range entry so the
      // price checker can tell the roll exceeds the base (issue #378).
      const text = [
        'Item Class: Amulets',
        'Rarity: Unique',
        'The Pandemonius',
        'Lapis Amulet',
        '--------',
        'Item Level: 81',
        '--------',
        '{ Unique Modifier — Damage, Elemental, Cold }',
        'Damage Penetrates 85(75)% Cold Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain('Damage Penetrates 85% Cold Resistance')
      expect(item.advancedMods?.[0].ranges).toEqual([{ value: 85, min: 75, max: 75 }])
    })

    it("strips signed (+/-) roll-range bounds on hybrid resistance mods (Ventor's Gamble)", () => {
      // Ventor's res lines roll across negative and positive, so the advanced
      // clipboard shows a signed upper bound, e.g. "+17(-40-+40)%". The "+40"
      // bound must be parsed (and stripped) the same as a bare or negative bound.
      const text = [
        'Item Class: Rings',
        'Rarity: Unique',
        "Ventor's Gamble",
        'Gold Ring',
        '--------',
        'Item Level: 82',
        '--------',
        '{ Unique Modifier — Elemental, Fire, Resistance }',
        '+17(-40-+40)% to Fire Resistance',
        '{ Unique Modifier — Elemental, Lightning, Resistance }',
        '-8(-40-+40)% to Lightning Resistance',
        '{ Unique Modifier }',
        '20(25--25)% reduced Rarity of Items found',
      ].join('\n')

      const item = parseItemText(text)!
      // The range notation is stripped from the displayed explicit text
      expect(item.explicits).toContain('+17% to Fire Resistance')
      expect(item.explicits).toContain('-8% to Lightning Resistance')
      expect(item.explicits).toContain('20% reduced Rarity of Items found')
      // And the signed bounds are captured as numeric ranges
      expect(item.advancedMods?.[0].ranges).toEqual([{ value: 17, min: -40, max: 40 }])
      expect(item.advancedMods?.[1].ranges).toEqual([{ value: -8, min: -40, max: 40 }])
      expect(item.advancedMods?.[2].ranges).toEqual([{ value: 20, min: 25, max: -25 }])
    })

    it('strips variant alternatives like Ghost Reaver()', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        'Ghost Reaver()',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain('Ghost Reaver')
    })

    it('strips variant alternatives like Bladefall(Fireball-Divine Blast)', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        'Bladefall(Fireball-Divine Blast) deals extra Damage',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain('Bladefall deals extra Damage')
    })

    it('strips "Unscalable Value" suffix', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        '+50 to maximum Life - Unscalable Value',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain('+50 to maximum Life')
    })

    it('pushes both individual and joined versions for multi-line mods', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        'Passives granting Fire Resistance',
        'also grant increased Maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      // Should have both individual lines and the joined version
      expect(item.explicits).toContain('Passives granting Fire Resistance')
      expect(item.explicits).toContain('also grant increased Maximum Life')
      expect(item.explicits).toContain('Passives granting Fire Resistance\nalso grant increased Maximum Life')
    })

    it('pushes intermediate contiguous joins for 3+ line mods (#559)', () => {
      // "Tacati's" pairs a two-line stat ("Trigger a Socketed Spell ... Cooldown" +
      // "Spells Triggered this way ...", one trade stat) with a third independent
      // line. Neither the single lines nor the whole-block join matches that stat,
      // so the 2-line prefix run has to be emitted too.
      const text = [
        'Item Class: Sceptres',
        'Rarity: Rare',
        'Phoenix Roar',
        'Void Sceptre',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Prefix Modifier "Tacati\'s" — Damage, Caster, Gem }',
        'Trigger a Socketed Spell on Using a Skill, with a 4 second Cooldown',
        'Spells Triggered this way have 150% more Cost',
        '70(70-74)% increased Spell Damage',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain(
        'Trigger a Socketed Spell on Using a Skill, with a 4 second Cooldown\nSpells Triggered this way have 150% more Cost',
      )
      expect(item.explicits).toContain('Spells Triggered this way have 150% more Cost\n70% increased Spell Damage')
      // Individual lines and the whole-block join are still emitted.
      expect(item.explicits).toContain('70% increased Spell Damage')
      expect(item.explicits).toContain(
        'Trigger a Socketed Spell on Using a Skill, with a 4 second Cooldown\nSpells Triggered this way have 150% more Cost\n70% increased Spell Damage',
      )
    })

    it('handles hybrid mods (socketed gem + bonus under one header)', () => {
      const text = [
        'Item Class: Helmets',
        'Rarity: Rare',
        'Test Helm',
        'Royal Burgonet',
        '--------',
        'Item Level: 85',
        '--------',
        '{ Prefix Modifier "The Elder\'s" (Tier: 1) }',
        'Socketed Gems are Supported by Level 20 Concentrated Effect \u2014 Unscalable Value',
        '25(23-25)% increased Area Damage',
        '{ Suffix Modifier "of the Magma" (Tier: 2) }',
        '+44(42-45)% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      // Both the socketed gem line and the hybrid bonus should be individual explicits
      expect(item.explicits).toContain('Socketed Gems are Supported by Level 20 Concentrated Effect')
      expect(item.explicits).toContain('25% increased Area Damage')
      expect(item.explicits).toContain('+44% to Fire Resistance')
    })

    it('handles eldritch mods (Searing Exarch)', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Searing Exarch Implicit Modifier (Grand) }',
        '+2% to maximum Fire Resistance',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        '+50 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      const eldritchMod = item.advancedMods?.find((m) => m.eldritch)
      expect(eldritchMod).toBeDefined()
      expect(eldritchMod?.type).toBe('implicit')
      expect(eldritchMod?.eldritchSource).toBe('searing-exarch')
      expect(item.implicits).toContain('+2% to maximum Fire Resistance')
    })

    it('handles Eater of Worlds eldritch mods', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Doom Shell',
        'Astral Plate',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Eater of Worlds Implicit Modifier (Exquisite) }',
        '+1% to all maximum Resistances',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        '+50 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      const eldritchMod = item.advancedMods?.find((m) => m.eldritch)
      expect(eldritchMod).toBeDefined()
      expect(eldritchMod?.type).toBe('implicit')
      expect(eldritchMod?.eldritchSource).toBe('eater-of-worlds')
    })

    it('leaves eldritchSource unset on an ordinary affix', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Doom Loop',
        'Iron Ring',
        '--------',
        'Item Level: 86',
        '--------',
        '{ Prefix Modifier "Test" (Tier: 1) -- Life }',
        '+50 to maximum Life',
      ].join('\n')

      const mod = parseItemText(text)!.advancedMods?.[0]
      expect(mod?.eldritch).toBe(false)
      expect(mod?.eldritchSource).toBeUndefined()
    })

    it('stops collecting mod lines at section separators', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Unique',
        'Praxis',
        'Paua Ring',
        '--------',
        'Item Level: 68',
        '--------',
        '{ Implicit Modifier }',
        '+30 to maximum Mana',
        '--------',
        '{ Unique Modifier }',
        '+25 to maximum Mana',
        '{ Unique Modifier }',
        '-8 to Total Mana Cost of Skills',
        '--------',
        'This is flavour text that should not leak into mods.',
      ].join('\n')

      const item = parseItemText(text)!
      // Flavour text should not appear in any mod lines
      const allModLines = item.advancedMods?.flatMap((m) => m.lines)
      expect(allModLines).not.toContain('This is flavour text that should not leak into mods.')
    })

    it('handles fractured mods in advanced format', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '{ Implicit Modifier -- Fire }',
        '+27% to Fire Resistance',
        '--------',
        '{ Fractured Prefix Modifier "Athlete\'s" (Tier: 3) -- Life }',
        '+42 to maximum Life',
        '{ Suffix Modifier "of the Furnace" (Tier: 2) -- Fire }',
        '+31% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      const fracturedMod = item.advancedMods?.find((m) => m.fractured)
      expect(fracturedMod).toBeDefined()
      expect(fracturedMod?.name).toBe("Athlete's")
    })

    it('handles crafted (Master Crafted) mods in advanced format', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '{ Implicit Modifier -- Fire }',
        '+27% to Fire Resistance',
        '--------',
        '{ Master Crafted Prefix Modifier "of Craft" (Rank: 1) -- Life }',
        '+35 to maximum Life',
      ].join('\n')

      const item = parseItemText(text)!
      const craftedMod = item.advancedMods?.find((m) => m.crafted)
      expect(craftedMod).toBeDefined()
    })

    it('handles PoE2 crafted mods (bare "Crafted" qualifier)', () => {
      const text = [
        'Item Class: Quarterstaves',
        'Rarity: Rare',
        'Demon Spell',
        'Skullcrusher Quarterstaff',
        '--------',
        'Item Level: 77',
        '--------',
        '{ Suffix Modifier "of the Arid" (Tier: 3) — Mana, Physical, Attack }',
        'Leeches 6.21(6-6.9)% of Physical Damage as Mana',
        '{ Crafted Suffix Modifier "of Calamity" (Tier: 3) — Attack, Critical }',
        '+3.46(3.11-3.8)% to Critical Hit Chance',
      ].join('\n')

      const item = parseItemText(text)!
      const craftedMod = item.advancedMods?.find((m) => m.crafted)
      expect(craftedMod).toBeDefined()
      expect(craftedMod?.name).toBe('of Calamity')
    })

    it('rebuilds implicits and explicits from advanced mods', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Rare',
        'Storm Knuckle',
        'Ruby Ring',
        '--------',
        'Item Level: 75',
        '--------',
        '{ Implicit Modifier -- Fire }',
        '+27% to Fire Resistance',
        '--------',
        '{ Prefix Modifier "Athlete\'s" (Tier: 3) -- Life }',
        '+42 to maximum Life',
        '{ Suffix Modifier "of the Furnace" (Tier: 2) -- Fire }',
        '+31% to Fire Resistance',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.implicits).toEqual(['+27% to Fire Resistance'])
      expect(item.explicits).toContain('+42 to maximum Life')
      expect(item.explicits).toContain('+31% to Fire Resistance')
    })
  })

  // ---------------------------------------------------------------------------
  // PoE2 enchantment headers ({ Enhancement } / { Corruption Enhancement })
  // ---------------------------------------------------------------------------

  describe('PoE2 enhancement headers', () => {
    it('captures a { Corruption Enhancement } implicit as an enchant', () => {
      const text = [
        'Item Class: Sceptres',
        'Rarity: Unique',
        'Font of Power',
        'Omen Sceptre',
        '--------',
        'Item Level: 68',
        '--------',
        '{ Corruption Enhancement }',
        '24(15-25)% increased Spirit',
        '--------',
        '{ Unique Modifier }',
        '34(30-50)% increased Spirit',
        '--------',
        'Corrupted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.enchants).toContain('24% increased Spirit')
      // The unique explicit still flows through advanced-mod parsing unchanged.
      expect(item.explicits).toContain('34% increased Spirit')
      // The corruption enchant must NOT leak into explicits/implicits.
      expect(item.explicits).not.toContain('24% increased Spirit')
      expect(item.implicits).not.toContain('24% increased Spirit')
    })

    it('captures { Enhancement } anointments and strips the Unscalable Value suffix', () => {
      const text = [
        'Item Class: Amulets',
        'Rarity: Normal',
        'Twisted Amulet',
        '--------',
        'Item Level: 73',
        '--------',
        '{ Enhancement }',
        'Allocates Sigil of Ice — Unscalable Value',
        '{ Enhancement }',
        'Allocates Inherited Strength — Unscalable Value',
        '--------',
        '{ Implicit Modifier }',
        '-1 Prefix Modifier allowed',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.enchants).toContain('Allocates Sigil of Ice')
      expect(item.enchants).toContain('Allocates Inherited Strength')
      // The genuine implicit still parses through the normal header path.
      expect(item.implicits).toContain('-1 Prefix Modifier allowed')
      expect(item.enchants).not.toContain('Allocates Sigil of Ice — Unscalable Value')
    })

    it('captures a signless whole-number explicit (Voices "Allocates N ... sockets")', () => {
      const text = [
        'Item Class: Jewels',
        'Rarity: Unique',
        'Voices',
        'Sapphire',
        '--------',
        'Limited to: 1',
        '--------',
        'Item Level: 79',
        '--------',
        'Allocates 2 Sinister Jewel sockets',
        '--------',
        "Only a madman would ignore a god's instructions.",
        '--------',
        'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.',
        '--------',
        'Corrupted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.explicits).toContain('Allocates 2 Sinister Jewel sockets')
      // The flavour quote must not leak into explicits.
      expect(item.explicits).not.toContain("Only a madman would ignore a god's instructions.")
    })
  })

  // ---------------------------------------------------------------------------
  // "You cannot use this item" warning line
  // ---------------------------------------------------------------------------

  describe('unusable item warning', () => {
    it('ignores the "You cannot use this item" line and parses the real name/base', () => {
      const text = [
        'Item Class: Wands',
        'Rarity: Rare',
        'You cannot use this item. Its stats will be ignored',
        '--------',
        'Gloom Needle',
        'Withered Wand',
        '--------',
        'Quality: +20% (augmented)',
        '--------',
        'Item Level: 81',
        '--------',
        '{ Prefix Modifier "Vile" (Tier: 3) — Damage, Chaos }',
        '81(75-89)% increased Chaos Damage',
        '--------',
        'Corrupted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.name).toBe('Gloom Needle')
      expect(item.baseType).toBe('Withered Wand')
      expect(item.itemClass).toBe('Wands')
      expect(item.rarity).toBe('Rare')
      expect(item.itemLevel).toBe(81)
      expect(item.explicits).toContain('81% increased Chaos Damage')
    })
  })

  describe('heist parsing', () => {
    it('parses heist job requirement from a contract (no unmet suffix)', () => {
      const text = [
        'Item Class: Contracts',
        'Rarity: Normal',
        'Contract: Bunker',
        '--------',
        'Requires Engineering (Level 3)',
        '--------',
        'Item Level: 83',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.heistJobs).toEqual([{ skill: 'Engineering', level: 3 }])
    })

    it('parses heist job requirement from a contract with "(unmet)" suffix', () => {
      const text = [
        'Item Class: Contracts',
        'Rarity: Normal',
        'Contract: Bunker',
        '--------',
        'Requires Engineering (Level 3 (unmet))',
        '--------',
        'Item Level: 83',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.heistJobs).toEqual([{ skill: 'Engineering', level: 3 }])
    })

    it('parses every job requirement from a blueprint (#591)', () => {
      const text = [
        'Item Class: Blueprints',
        'Rarity: Rare',
        'Chimeric Pledge',
        'Blueprint: Bunker',
        '--------',
        'Area Level: 83',
        'Wings Revealed: 1/3',
        'Escape Routes Revealed: 1/6',
        'Reward Rooms Revealed: 3/21',
        'Requires Demolition (Level 2)',
        'Requires Counter-Thaumaturgy (Level 5)',
        'Requires Trap Disarmament (Level 1)',
        'Item Quantity: +58%',
        '--------',
        'Item Level: 84',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.heistJobs).toEqual([
        { skill: 'Demolition', level: 2 },
        { skill: 'Counter-Thaumaturgy', level: 5 },
        { skill: 'Trap Disarmament', level: 1 },
      ])
    })

    it('parses wings revealed and total from a blueprint', () => {
      const text = [
        'Item Class: Blueprints',
        'Rarity: Magic',
        'Shocking Blueprint: Bunker of Drought',
        '--------',
        'Area Level: 83',
        'Wings Revealed: 1/3',
        '--------',
        'Item Level: 84',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.wingsRevealed).toBe(1)
      expect(item.wingsTotal).toBe(3)
    })

    it('parses Heist Target property from a blueprint', () => {
      const text = [
        'Item Class: Blueprints',
        'Rarity: Normal',
        'Blueprint: Bunker',
        '--------',
        'Heist Target: Currency',
        'Area Level: 83',
        'Wings Revealed: 3/3',
        '--------',
        'Item Level: 83',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.heistTarget).toBe('Currency')
    })

    it('parses Heist Targets are always line as heistTarget', () => {
      const text = [
        'Item Class: Blueprints',
        'Rarity: Normal',
        'Blueprint: Bunker',
        '--------',
        'Area Level: 83',
        'Wings Revealed: 1/3',
        '--------',
        'Heist Targets are always Enchanted Armaments',
        '--------',
        'Item Level: 83',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.heistTarget).toBe('Enchanted Armaments')
    })
  })

  // ---------------------------------------------------------------------------
  // Grants Skill parsing (PoE2 unique/corrupted items)
  // ---------------------------------------------------------------------------

  describe('grantedSkills parsing', () => {
    it('parses a single Grants Skill line from the Serles Grit clipboard', () => {
      const text = [
        'Item Class: One Hand Maces',
        'Rarity: Unique',
        "Serle's Grit",
        'Kalguuran Forgehammer',
        '--------',
        'Physical Damage: 58-104 (augmented)',
        'Critical Hit Chance: 5.00%',
        'Attacks per Second: 1.45',
        '--------',
        'Requires: Level 64 (unmet), 100 (unmet) Str',
        '--------',
        'Sockets: S S S ',
        '--------',
        'Item Level: 68',
        '--------',
        '{ Implicit Modifier }',
        'Has 3 Sockets',
        '--------',
        'Grants Skill: Level 15 Runic Tempering',
        '--------',
        '{ Unique Modifier }',
        'Maximum Quality is 40%',
        '{ Unique Modifier — Damage, Physical, Attack }',
        'Adds 25(23-30) to 49(35-55) Physical Damage',
        '{ Unique Modifier — Attribute }',
        '+29(20-30) to Strength',
        '{ Unique Modifier }',
        'Skills which Empower an Attack have 11(10-20)% chance to not count that Attack',
        '{ Unique Modifier — Damage, Physical }',
        '44(40-50) to 91(80-100) added Physical Thorns damage per Runic Plate',
        '--------',
        'A common soldier from a common family kept hammering into the night',
        'after each grueling march, his eyes afire with starlight and determination.',
        'Few suspected that he would one day become the greatest among them.',
        '--------',
        'Note: ~b/o 1 exalted',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.grantedSkills).toBeDefined()
      expect(item.grantedSkills).toHaveLength(1)
      expect(item.grantedSkills![0]).toBe('Grants Skill: Level 15 Runic Tempering')
    })

    it('captures multiple Grants Skill lines on one item', () => {
      const text = [
        'Item Class: One Hand Maces',
        'Rarity: Unique',
        'Test Hammer',
        'Kalguuran Forgehammer',
        '--------',
        'Item Level: 68',
        '--------',
        'Grants Skill: Level 15 Runic Tempering',
        '--------',
        'Grants Skill: Level 10 Frost Shield',
        '--------',
        '+20 to Strength',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.grantedSkills).toHaveLength(2)
      expect(item.grantedSkills).toContain('Grants Skill: Level 15 Runic Tempering')
      expect(item.grantedSkills).toContain('Grants Skill: Level 10 Frost Shield')
    })

    it('omits grantedSkills when no Grants Skill lines are present', () => {
      const text = [
        'Item Class: Rings',
        'Rarity: Unique',
        'Praxis',
        'Paua Ring',
        '--------',
        'Item Level: 68',
        '--------',
        '+30 to maximum Mana (implicit)',
        '--------',
        '+25 to maximum Mana',
      ].join('\n')

      const item = parseItemText(text)!
      expect(item.grantedSkills).toBeUndefined()
    })
  })

  describe('PoE2 socketed rune mods', () => {
    it('extracts a (rune) line into runes[] when it sits in its own section', () => {
      const text = [
        'Item Class: Helmets',
        'Rarity: Unique',
        'Goldrim',
        'Felt Cap',
        '--------',
        'Item Level: 80',
        '--------',
        '+9 to Dexterity (rune)',
        '--------',
        '+48 to Evasion Rating',
        '10% increased Rarity of Items found',
        '+34% to all Elemental Resistances',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.runes).toEqual(['+9 to Dexterity'])
      expect(item.explicits).not.toContain('+9 to Dexterity (rune)')
    })

    it('drops a (rune) line that shares the explicit block, keeping it out of explicits', () => {
      const text = [
        'Item Class: Body Armours',
        'Rarity: Rare',
        'Sample Armour',
        'Plate',
        '--------',
        'Item Level: 80',
        '--------',
        '+9 to Dexterity (rune)',
        '+48 to Evasion Rating',
        '+34% to all Elemental Resistances',
      ].join('\n')
      const item = parseItemText(text)!
      expect(item.runes).toEqual(['+9 to Dexterity'])
      expect(item.explicits).toEqual(['+48 to Evasion Rating', '+34% to all Elemental Resistances'])
    })
  })

  // 3.30 Viscera (Wickerman body parts). The copy text carries no "Rarity:" line
  // at all, the roll is an implicit with no "(implicit)" suffix, and low/high
  // tiers print a "Lesser"/"Greater" display prefix that neither the trade type
  // list nor item filters (BaseType == "Pocked Leg") include.
  describe('3.30 Viscera', () => {
    // In-game Ctrl+C (advanced format).
    const lesserPockedLeg = [
      'Item Class: Viscera',
      'Lesser Pocked Leg',
      '--------',
      'Lower Limb',
      '--------',
      'Item Level: 34',
      '--------',
      '{ Implicit Modifier }',
      '25(20-30)% increased Armour from Equipped Helmet and Gloves',
      '--------',
      'Take this to the Wickerman in a town or hideout to attach it.',
    ].join('\n')

    // Plain format, as a trade listing's copy text prints it.
    const greaterGoatHoof = [
      'Item Class: Viscera',
      'Greater Flaming Goat Hoof',
      '--------',
      'Lower Limb',
      '--------',
      'Item Level: 81',
      '--------',
      '1% increased Fire Damage per 20 Strength',
      '--------',
      'Take this to the Wickerman in a town or hideout to attach it.',
      '--------',
      'Note: ~b/o 1 mirror',
    ].join('\n')

    const solarShield = [
      'Item Class: Viscera',
      'Solar Shield',
      '--------',
      'Upper Limb',
      '--------',
      'Item Level: 60',
      '--------',
      '{ Implicit Modifier }',
      '5(5-6)% of Physical Damage from Hits taken as Fire Damage',
      '--------',
      'Take this to the Wickerman in a town or hideout to attach it.',
    ].join('\n')

    it('parses an item that has no Rarity line as Normal', () => {
      const item = parseItemText(solarShield)!

      expect(item).not.toBeNull()
      expect(item.itemClass).toBe('Viscera')
      expect(item.rarity).toBe('Normal')
      expect(item.name).toBe('Solar Shield')
      expect(item.baseType).toBe('Solar Shield')
      expect(item.itemLevel).toBe(60)
    })

    it('keeps the tier prefix on the name and drops it from the base type', () => {
      const lesser = parseItemText(lesserPockedLeg)!
      expect(lesser.name).toBe('Lesser Pocked Leg')
      expect(lesser.baseType).toBe('Pocked Leg')

      const greater = parseItemText(greaterGoatHoof)!
      expect(greater.name).toBe('Greater Flaming Goat Hoof')
      expect(greater.baseType).toBe('Flaming Goat Hoof')
    })

    it('reads the roll as an implicit in the advanced format', () => {
      const item = parseItemText(lesserPockedLeg)!

      expect(item.implicits).toEqual(['25% increased Armour from Equipped Helmet and Gloves'])
      expect(item.explicits).toEqual([])
    })

    it('reads the roll as an implicit in the plain format and skips the description', () => {
      const item = parseItemText(greaterGoatHoof)!

      expect(item.implicits).toEqual(['1% increased Fire Damage per 20 Strength'])
      expect(item.explicits).toEqual([])
    })

    // Plain-copy rolls with no "+N" / "N%" shape were dropped as flavour by the
    // generic section scan (#699 sweep). Texts from live Covens listings.
    it('reads a value-less plain-format roll as an implicit', () => {
      const item = parseItemText(
        [
          'Item Class: Viscera',
          "Greater Incarnation of Fear's Head",
          '--------',
          'Head',
          '--------',
          'Item Level: 87',
          '--------',
          'Your Chaos Damage can Freeze',
          '--------',
          'Take this to the Wickerman in a town or hideout to attach it.',
        ].join('\n'),
      )!

      expect(item.implicits).toEqual(['Your Chaos Damage can Freeze'])
      expect(item.explicits).toEqual([])
    })

    it('reads a bare-integer plain-format roll past a Requirements section', () => {
      const item = parseItemText(
        [
          'Item Class: Viscera',
          'Spiked Carapace',
          '--------',
          'Torso',
          '--------',
          'Requirements:',
          'Level: 54',
          '--------',
          'Item Level: 75',
          '--------',
          'Reflects 467 Cold Damage to Melee Attackers',
          '--------',
          'Take this to the Wickerman in a town or hideout to attach it.',
          '--------',
          'Note: ~b/o 1 alch',
        ].join('\n'),
      )!

      expect(item.implicits).toEqual(['Reflects 467 Cold Damage to Melee Attackers'])
    })

    it("reads a unique's rolls and not its flavour text", () => {
      const item = parseItemText(
        [
          'Item Class: Viscera',
          "Coven Queen's Crown",
          '--------',
          'Head',
          '--------',
          'Item Level: 85',
          '--------',
          '6% additional Physical Damage Reduction',
          'Hits have 13% chance to treat Enemy Monster Cold Resistance values as inverted',
          '--------',
          'Sinew cleft from bone, the crown was placed atop her head,',
          'eyes alight with shadow.',
          '--------',
          'Take this to the Wickerman in a town or hideout to attach it.',
        ].join('\n'),
      )!

      expect(item.implicits.filter((l) => !l.includes('\n'))).toEqual([
        '6% additional Physical Damage Reduction',
        'Hits have 13% chance to treat Enemy Monster Cold Resistance values as inverted',
      ])
      expect(item.implicits.some((l) => l.includes('Sinew'))).toBe(false)
    })

    it('lands on the filter block that names the base without its tier prefix', () => {
      const filter = parseFilterFile(
        'viscera.filter',
        [
          'Show # $type->viscera $tier->t4',
          '\tClass == "Viscera"',
          '\tBaseType == "Pocked Arm" "Pocked Leg" "Solar Shield"',
          '\tSetFontSize 45',
          '',
          'Show # $type->viscera $tier->restex',
          '\tClass == "Viscera"',
          '\tSetFontSize 40',
        ].join('\n'),
      )

      const match = findMatchingBlocks(filter, parseItemText(lesserPockedLeg)!).find((m) => m.isFirstMatch)

      expect(match?.block.tierTag?.tier).toBe('t4')
    })
  })
})

describe('weapon-type header line (#697)', () => {
  it('skips the bare "Bow" header but keeps mods that start with "Bow"', () => {
    const text = [
      'Item Class: Bows',
      'Rarity: Rare',
      'Hate Thirst',
      'Spine Bow',
      '--------',
      'Bow',
      'Physical Damage: 40-120',
      'Critical Strike Chance: 6.00%',
      'Attacks per Second: 1.40',
      '--------',
      'Requirements:',
      'Level: 64',
      'Dex: 212',
      '--------',
      'Sockets: G-G-G ',
      '--------',
      'Item Level: 84',
      '--------',
      'Bow Attacks fire an additional Arrow',
      '120% increased Physical Damage',
      '+25% to Global Critical Strike Multiplier',
    ].join('\n')
    expect(parseItemText(text)?.explicits).toEqual([
      'Bow Attacks fire an additional Arrow',
      '120% increased Physical Damage',
      '+25% to Global Critical Strike Multiplier',
    ])
  })
})
