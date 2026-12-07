import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: { on: vi.fn(), handle: vi.fn(), removeListener: vi.fn() },
  app: { userAgentFallback: 'Scalpel-Test/1.0', on: vi.fn(), isReady: () => false },
  net: { request: vi.fn() },
}))

import { setPoeVersion } from '../game-state'
import { parseItemText } from './clipboard'
import { defensesFromPoeItem, itemInfoFromPoeItem, tradeItemFromPoeItem } from './item-info'
import { _setStatEntriesForTests, matchItemMods } from './stat-matcher'
import { buildTradeQuery, type StatFilter } from './trade'

// #693: unrevealed veiled affixes search via misc_filters.veiled.
const HEADER = `Item Class: Thrusting One Hand Swords
Rarity: Unique
Paradoxica
Vaal Rapier
--------
One Handed Sword
Physical Damage: 22-87
--------
Item Level: 84
--------`

const ADVANCED = `${HEADER}
{ Unique Modifier — Damage, Physical, Attack }
Attacks with this Weapon deal Double Damage
+18% to Global Critical Strike Multiplier
{ Prefix Modifier "Veiled" (Tier: 1) }
Veiled Prefix
{ Suffix Modifier "of the Veil" (Tier: 1) }
Veiled Suffix`

const BASIC = `${HEADER}
Attacks with this Weapon deal Double Damage
+18% to Global Critical Strike Multiplier
Veiled Prefix
Veiled Suffix`

const REVEALED = `${HEADER}
Attacks with this Weapon deal Double Damage
+18% to Global Critical Strike Multiplier`

function run(text: string) {
  const item = parseItemText(text)!
  const filters = matchItemMods(
    item.explicits,
    item.implicits,
    defensesFromPoeItem(item),
    itemInfoFromPoeItem(item),
    item.advancedMods,
    90,
  )
  return { item, filters, chip: filters.find((f) => f.id === 'misc.veiled') }
}

const miscFilters = (item: ReturnType<typeof run>['item'], filters: StatFilter[]): Record<string, unknown> => {
  const q = buildTradeQuery(tradeItemFromPoeItem(item), filters, { loggedIn: false }).body.query as {
    filters?: { misc_filters?: { filters?: Record<string, unknown> } }
  }
  return q.filters?.misc_filters?.filters ?? {}
}

beforeEach(() => {
  setPoeVersion(1)
  _setStatEntriesForTests([])
})

describe('veiled affixes (#693)', () => {
  for (const [label, text] of [
    ['advanced', ADVANCED],
    ['basic', BASIC],
  ] as const) {
    it(`flags a ${label} copy and drops the veiled lines from the explicits`, () => {
      const { item } = run(text)
      expect(item.veiled).toBe(true)
      expect(item.explicits.some((l) => /Veiled (Prefix|Suffix)/.test(l))).toBe(false)
    })

    it(`sends veiled: true for a ${label} copy`, () => {
      const { item, filters, chip } = run(text)
      expect(chip?.chipState).toBe('yes')
      expect(miscFilters(item, filters).veiled).toEqual({ option: 'true' })
    })
  }

  it('sends veiled: false when the chip is set to No, and nothing when Any', () => {
    const { item, filters } = run(ADVANCED)
    const set = (state: 'no' | undefined) =>
      filters.map((f) => (f.id === 'misc.veiled' ? { ...f, chipState: state } : f))
    expect(miscFilters(item, set('no')).veiled).toEqual({ option: 'false' })
    expect(miscFilters(item, set(undefined)).veiled).toBeUndefined()
  })

  it('drops the veiled filter from an unidentified search', () => {
    const { item, filters } = run(ADVANCED)
    const unid = filters.map((f) => (f.id === 'misc.identified' ? { ...f, enabled: true } : f))
    expect(unid.some((f) => f.id === 'misc.identified')).toBe(true)
    expect(miscFilters(item, unid).veiled).toBeUndefined()
    expect(miscFilters(item, unid).identified).toEqual({ option: 'false' })
  })

  it('makes no chip for a revealed copy', () => {
    const { item, chip } = run(REVEALED)
    expect(item.veiled).toBeUndefined()
    expect(chip).toBeUndefined()
  })
})
