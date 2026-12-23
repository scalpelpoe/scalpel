import { describe, expect, it } from 'vitest'
import { WAYSTONE_MODS, getWaystoneMods } from '../waystone-mods'
import { TABLET_MODS, getTabletMods } from '../tablet-mods'
import { RELIC_MODS, getRelicMods } from '../relic-mods'
import { WAYSTONE_MODS_TR } from './waystone-mods-tr'
import { TABLET_MODS_TR } from './tablet-mods-tr'
import { RELIC_MODS_TR } from './relic-mods-tr'
import { TABLET_TYPE_TOKENS_TR, VENDOR_TOKENS_TR } from './poe2-tokens-tr'

function sampleRender(text: string, num: string): string {
  return text.replace(/#/g, num).replace(/\|/g, '\n')
}

describe('PoE2 Turkish regex datasets (poe2db.tw/tr)', () => {
  it('keeps the English fallback for new Waystones and covers every Tablet and Relic ID', () => {
    const localized = getWaystoneMods('tr')
    expect(localized.some((mod) => mod.translated)).toBe(true)
    expect(TABLET_MODS.length).toBe(86)
    expect(RELIC_MODS.length).toBe(31)

    for (const [i, mod] of WAYSTONE_MODS.entries()) {
      const tr = WAYSTONE_MODS_TR[mod.id]
      if (tr) expect(localized[i]).toMatchObject(tr)
      else expect(localized[i]).toEqual(mod)
    }
    for (const mod of TABLET_MODS) {
      expect(TABLET_MODS_TR[mod.id], `Missing Tablet mod ${mod.id}`).toBeDefined()
    }
    for (const mod of RELIC_MODS) {
      expect(RELIC_MODS_TR[mod.id], `Missing Relic mod ${mod.id}`).toBeDefined()
    }
  })

  it('compiles, self-matches, and keeps collision-free translated tokens in Waystones', () => {
    const mods = getWaystoneMods('tr')
    expect(mods).toHaveLength(WAYSTONE_MODS.length)

    for (const mod of mods) {
      const re = new RegExp(mod.regex, 'i')
      expect(re.test(sampleRender(mod.text, '15')), `Waystone ${mod.id} regex "${mod.regex}" failed 15`).toBe(true)
      expect(re.test(sampleRender(mod.text, '0')), `Waystone ${mod.id} regex "${mod.regex}" failed 0`).toBe(true)
      if (WAYSTONE_MODS_TR[mod.id]) expect(mod.searchText?.trim().length).toBeGreaterThan(0)

      if (mod.translated) {
        expect(mod.regex).not.toContain('#')
        for (const other of mods) {
          if (other.id === mod.id) continue
          expect(
            re.test(sampleRender(other.text, '15')),
            `Waystone TR ${mod.id} ("${mod.regex}") collided with ${other.id} ("${other.text}")`,
          ).toBe(false)
        }
      }

      if (mod.ranges.length > 0) {
        expect(re.test(sampleRender(mod.text, '25'))).toBe(true)
      }
    }
  })

  it('compiles, self-matches, and keeps collision-free translated tokens in Tablets', () => {
    const mods = getTabletMods('tr')
    expect(mods).toHaveLength(86)

    for (const mod of mods) {
      const re = new RegExp(mod.regex, 'i')
      expect(re.test(sampleRender(mod.text, '15')), `Tablet ${mod.id} regex "${mod.regex}" failed 15`).toBe(true)
      expect(re.test(sampleRender(mod.text, '0')), `Tablet ${mod.id} regex "${mod.regex}" failed 0`).toBe(true)
      expect(mod.searchText?.trim().length).toBeGreaterThan(0)

      if (mod.translated) {
        expect(mod.regex).not.toContain('#')
        for (const other of mods) {
          if (other.id === mod.id) continue
          expect(
            re.test(sampleRender(other.text, '15')),
            `Tablet TR ${mod.id} ("${mod.regex}") collided with ${other.id} ("${other.text}")`,
          ).toBe(false)
        }
      }

      if (mod.ranges.length > 0) {
        expect(re.test(sampleRender(mod.text, '25'))).toBe(true)
      }
    }
  })

  it('compiles, self-matches, and keeps searchable Relics dataset', () => {
    const mods = getRelicMods('tr')
    expect(mods).toHaveLength(31)

    for (const mod of mods) {
      const re = new RegExp(mod.regex, 'i')
      expect(re.test(sampleRender(mod.text, '15')), `Relic ${mod.id} regex "${mod.regex}" failed 15`).toBe(true)
      expect(re.test(sampleRender(mod.text, '0')), `Relic ${mod.id} regex "${mod.regex}" failed 0`).toBe(true)
      expect(mod.searchText?.trim().length).toBeGreaterThan(0)

      if (mod.ranges.length > 0) {
        expect(re.test(sampleRender(mod.text, '25'))).toBe(true)
      }
    }
  })

  it('matches all 8 official Turkish Tablet base names without cross-type collisions', () => {
    const tabletNames: Record<keyof typeof TABLET_TYPE_TOKENS_TR, string> = {
      irradiated: 'Işın Almış Tablet',
      ritual: 'Ritüel Tableti',
      delirium: 'Hezeyan Tableti',
      breach: 'Yarık Tableti',
      abyss: 'Uçurum Tableti',
      temple: 'Tapınak Tableti',
      overseer: 'Gözetmen Tableti',
      expedition: 'Keşif Tableti',
    }

    const keys = Object.keys(tabletNames) as Array<keyof typeof TABLET_TYPE_TOKENS_TR>
    for (const key of keys) {
      const re = new RegExp(TABLET_TYPE_TOKENS_TR[key], 'i')
      expect(re.test(tabletNames[key]), `Token "${TABLET_TYPE_TOKENS_TR[key]}" must match ${tabletNames[key]}`).toBe(
        true,
      )

      for (const otherKey of keys) {
        if (otherKey === key) continue
        expect(
          re.test(tabletNames[otherKey]),
          `Token "${TABLET_TYPE_TOKENS_TR[key]}" must not collide with ${tabletNames[otherKey]}`,
        ).toBe(false)
      }
    }
  })

  it('matches real poe2db.tw/tr Vendor tooltip lines across mods, properties, and item classes', () => {
    const checks: Array<[string, string]> = [
      [VENDOR_TOKENS_TR.rarity.prefix + VENDOR_TOKENS_TR.rarity.rare, 'Nadirlik: Nadir'],
      [VENDOR_TOKENS_TR.characterLevelPrefix + '42', 'Gerektirdiği: Seviye 42'],
      [VENDOR_TOKENS_TR.itemLevelPrefix + '79', 'Eşya Seviyesi: 79'],
      [VENDOR_TOKENS_TR.itemProperty.quality, 'Kalite: +20%'],
      [VENDOR_TOKENS_TR.itemProperty.sockets, 'Yuvalar: S S'],
      [VENDOR_TOKENS_TR.movementSpeedPrefix + '30' + VENDOR_TOKENS_TR.movementSpeedSuffix, '%30 hareket hızı artışı'],
      [VENDOR_TOKENS_TR.movementSpeedAll, '%20 hareket hızı artışı'],
      [VENDOR_TOKENS_TR.resistances.fire, 'Ateş Direncine +%35'],
      [VENDOR_TOKENS_TR.resistances.cold, 'Soğuk Direncine +%28'],
      [VENDOR_TOKENS_TR.resistances.lightning, 'Yıldırım Direncine +%24'],
      [VENDOR_TOKENS_TR.resistances.chaos, 'Kaos Direncine +%19'],
      [VENDOR_TOKENS_TR.itemMods.spellDamage, 'Büyü Hasarında %45 artış'],
      [VENDOR_TOKENS_TR.itemMods.spirit, 'Ruha +30'],
      [VENDOR_TOKENS_TR.itemMods.maxLife, 'Maksimum Cana +75'],
      [VENDOR_TOKENS_TR.itemMods.attackSpeed, 'Saldırı Hızında %12 artış'],
      [VENDOR_TOKENS_TR.itemMods.skillLevelSpell, 'Tüm Büyü Yeteneklerinin Seviyesine +2'],
      [VENDOR_TOKENS_TR.itemClassPrefix + VENDOR_TOKENS_TR.itemClass.boots, 'Eşya Sınıfı: Ayakkabılar'],
      [VENDOR_TOKENS_TR.itemClassPrefix + VENDOR_TOKENS_TR.itemClass.rings, 'Eşya Sınıfı: Yüzükler'],
      [VENDOR_TOKENS_TR.itemClassPrefix + VENDOR_TOKENS_TR.itemClass.staves, 'Eşya Sınıfı: Asalar'],
      [VENDOR_TOKENS_TR.itemClassPrefix + VENDOR_TOKENS_TR.itemClass.shields, 'Eşya Sınıfı: Kalkanlar'],
      [VENDOR_TOKENS_TR.itemClassPrefix + VENDOR_TOKENS_TR.itemClass.bucklers, 'Eşya Sınıfı: Küçük Kalkanlar'],
    ]

    for (const [pattern, tooltipLine] of checks) {
      expect(new RegExp(pattern, 'i').test(tooltipLine), `"${pattern}" should match "${tooltipLine}"`).toBe(true)
    }
  })
})
