import { describe, expect, it } from 'vitest'
import { parseItemText } from '@main/trade/clipboard'
import { craftOfExileUrl } from './craft-of-exile'

const ring = `Item Class: Rings
Rarity: Rare
Armageddon Spiral
Two-Stone Ring
--------
Requirements:
Level: 65
--------
Item Level: 85
--------
{ Implicit Modifier — Elemental, Fire, Cold, Resistance }
+14(12-16)% to Fire and Cold Resistances
--------
{ Prefix Modifier "Glittering" (Tier: 9) — Defences, Energy Shield }
+11(9-12) to maximum Energy Shield
{ Suffix Modifier "of Expertise" (Tier: 1) — Caster, Speed }
15(13-16)% increased Cast Speed`

describe('craftOfExileUrl', () => {
  it.each([
    ['Fire and Cold', 'Ring14'],
    ['Fire and Lightning', 'Ring12'],
    ['Cold and Lightning', 'Ring13'],
  ])('imports the %s Two-Stone base and its rolls', (resists, base) => {
    const item = parseItemText(ring.replace('Fire and Cold', resists))!
    const url = new URL(craftOfExileUrl(item, 1)!)
    expect(url.origin).toBe('https://beta.craftofexile.com')
    expect(url.searchParams.get('game')).toBe('poe1')
    expect(JSON.parse(url.searchParams.get('eimport')!)).toMatchObject({
      i: `Metadata/Items/Rings/${base}`,
      ip: [[14]],
      l: 85,
      m: [
        { k: 'IncreasedEnergyShield3', v: [11] },
        { k: 'IncreasedCastSpeed3', v: [15] },
      ],
    })
  })

  it.each([1, 2] as const)('preserves special item text for PoE %i', (game) => {
    const text = ring
      .replace('Armageddon Spiral', 'Doom & Glory')
      .replace('Prefix Modifier', 'Desecrated Prefix Modifier')
    const item = parseItemText(text.replaceAll('\n', '\r\n'))!
    const url = new URL(craftOfExileUrl(item, game)!)
    expect(url.searchParams.get('game')).toBe(`poe${game}`)
    expect(url.searchParams.get('eimport')).toBe(text)
  })

  it('imports normal bases and skips unsupported or incomplete captures', () => {
    const text = 'Item Class: Boots\nRarity: Normal\nRawhide Boots\n--------\nItem Level: 84'
    const item = parseItemText(text)!
    expect(new URL(craftOfExileUrl(item, 1)!).searchParams.get('eimport')).toBe(text)
    expect(craftOfExileUrl(parseItemText(text.replace('Normal', 'Magic'))!, 1)).toBeUndefined()
    expect(craftOfExileUrl({ ...item, originalItemText: undefined }, 1)).toBeUndefined()
    expect(craftOfExileUrl({ ...item, identified: false }, 1)).toBeUndefined()
    expect(craftOfExileUrl({ ...item, rarity: 'Unique' }, 1)).toBeUndefined()
  })
})
