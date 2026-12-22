import { describe, expect, it } from 'vitest'
import { runeModsForClass } from './socketed-rune'

const IRON = [
  'Martial Weapon: 20% increased Physical Damage',
  'Wand or Staff: 35% increased Spell Damage',
  'Armour: 20% increased Armour, Evasion and Energy Shield',
]

describe('runeModsForClass', () => {
  it('picks the line for a martial weapon, a caster weapon or armour', () => {
    expect(runeModsForClass(IRON, 'Spears')).toEqual(['20% increased Physical Damage'])
    expect(runeModsForClass(IRON, 'Staves')).toEqual(['35% increased Spell Damage'])
    expect(runeModsForClass(IRON, 'Body Armours')).toEqual(['20% increased Armour, Evasion and Energy Shield'])
    expect(runeModsForClass(IRON, 'Targes')).toEqual(['20% increased Armour, Evasion and Energy Shield'])
  })

  it('applies a bare label to the lines below it and drops the Bonded heading', () => {
    const bonded = [
      'Bonded:',
      'Martial Weapon: 20% increased effect of Fully Broken Armour',
      'Armour:',
      '+20 to maximum Life',
      '+20 to maximum Mana',
    ]
    expect(runeModsForClass(bonded, 'Gloves')).toEqual(['+20 to maximum Life', '+20 to maximum Mana'])
    expect(runeModsForClass(bonded, 'Bows')).toEqual(['20% increased effect of Fully Broken Armour'])
  })

  it.each([
    ['Crossbow Bow or Spear', ['Crossbows', 'Bows', 'Spears'], ['Claws']],
    ['Maces or Talisman', ['One Hand Maces', 'Two Hand Maces', 'Talismans'], ['One Hand Axes']],
    ['Martial Or Caster Weapon', ['Flails', 'Wands', 'Staves'], ['Sceptres', 'Helmets']],
    ['One Hand Mace or Quarterstaff', ['One Hand Maces', 'Quarterstaves'], ['Two Hand Maces', 'Staves']],
    ['Bow', ['Bows'], ['Crossbows']],
    ['Crossbow', ['Crossbows'], ['Bows']],
    ['Staff', ['Staves'], ['Quarterstaves']],
    ['Quarterstaff', ['Quarterstaves'], ['Staves']],
    ['Body Armours', ['Body Armours'], ['Helmets']],
    ['Helmets', ['Helmets'], ['Body Armours']],
    ['Shield', ['Shields', 'Tower Shields', 'Crest Shields', 'Targes'], ['Bucklers']],
  ])('matches %s', (label, hits, misses) => {
    const lines = [`${label}: effect`, 'always']
    for (const cls of hits) expect(runeModsForClass(lines, cls)).toEqual(['effect', 'always'])
    for (const cls of misses) expect(runeModsForClass(lines, cls)).toEqual(['always'])
  })

  it('returns every line with its label when none match the class', () => {
    expect(runeModsForClass(IRON, 'Rings')).toEqual(IRON)
    expect(runeModsForClass(['Bonded:', 'Armour:', '+20 to maximum Life'], 'Bows')).toEqual([
      'Armour: +20 to maximum Life',
    ])
  })

  it('treats other text before a colon as part of the mod', () => {
    const lines = ['Grants Skill: Spear Throw']
    expect(runeModsForClass(lines, 'Gloves')).toEqual(lines)
  })
})
