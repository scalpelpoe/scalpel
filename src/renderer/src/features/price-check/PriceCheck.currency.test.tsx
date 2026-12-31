// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PoeItem, RuntimeSettings } from '@shared/types'
import { PriceCheck } from './PriceCheck'
import type { StatFilter } from './types'

vi.mock('../../shared/use-auth', () => ({
  useAuth: () => ({ auth: { loggedIn: true }, loggedIn: true, login: vi.fn() }),
}))

function sampleItem(overrides: Partial<PoeItem> = {}): PoeItem {
  return {
    itemClass: 'Waystones',
    rarity: 'Rare',
    name: 'Dread Path',
    baseType: 'Waystone (Tier 15)',
    mapTier: 15,
    itemLevel: 80,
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
    explicits: ['+50% increased Rarity of Items found in this Area'],
    implicits: [],
    enchants: [],
    imbues: [],
    ...overrides,
  } as PoeItem
}

const filters: StatFilter[] = [
  {
    id: 'misc.basetype',
    text: 'Waystone (Tier 15)',
    value: null,
    min: null,
    max: null,
    enabled: true,
    type: 'misc',
  },
  {
    id: 'explicit.stat_1',
    text: '+#% increased Rarity of Items found in this Area',
    value: 50,
    min: 45,
    max: null,
    enabled: true,
    type: 'explicit',
  },
]

function makeSettings(tradePriceOption: string): RuntimeSettings {
  return {
    poeVersion: 2,
    tradeNeverAutoSearch: true,
    tradeStatus: 'securable',
    tradeDefaultListedTime: '',
    activeProfile: {
      id: 'poe2',
      name: 'PoE2',
      gameVariant: 2,
      league: 'Standard',
      filterPath: '',
      filterDir: '',
      tradePriceOption,
    },
  } as unknown as RuntimeSettings
}

describe('PriceCheck waystone & tablet buyout currency memory', () => {
  let profileDefault: string
  let setProfileSettingForGame: ReturnType<typeof vi.fn<typeof window.api.setProfileSettingForGame>>

  beforeEach(() => {
    localStorage.clear()
    profileDefault = 'exalted_divine'
    setProfileSettingForGame = vi.fn<typeof window.api.setProfileSettingForGame>()
    ;(window as unknown as { api: Partial<typeof window.api> }).api = {
      getSettings: vi.fn(async () => makeSettings(profileDefault)),
      setProfileSettingForGame,
      checkBulkItem: vi.fn(async () => false),
      getPriceCheckOverrides: vi.fn(async () => ({ scopes: [], entries: [] })),
      exchangeDetails: vi.fn(async () => null),
      uniqueTracker: vi.fn(async () => null),
      onRateLimit: vi.fn(() => () => {}),
      onTradePenalty: vi.fn(() => () => {}),
      recordPrefObservation: vi.fn(),
      tradeSearch: vi.fn(),
    }
  })

  it('remembers currency across Waystones independently from Tablets without touching Settings or Reset', async () => {
    const { unmount } = render(
      <PriceCheck
        item={sampleItem()}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={1}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )

    fireEvent.click(await screen.findByTitle(/Buyout currency: Exalted or Divine/))
    expect(await screen.findByTitle(/Buyout currency: Ex, Chaos or Divine/)).toBeTruthy()
    expect(setProfileSettingForGame).not.toHaveBeenCalled()
    expect(screen.queryByText('Reset')).toBeNull()
    unmount()

    // Another Waystone (even different rarity) reuses the remembered currency.
    const anotherWaystone = render(
      <PriceCheck
        item={sampleItem({ name: 'Waystone (Tier 14)', baseType: 'Waystone (Tier 14)', rarity: 'Normal', mapTier: 14 })}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={2}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )
    expect(await screen.findByTitle(/Buyout currency: Ex, Chaos or Divine/)).toBeTruthy()
    anotherWaystone.unmount()

    // Tablets keep their own override, falling back to Settings default until changed.
    const tablet1 = render(
      <PriceCheck
        item={sampleItem({ name: 'Breach Tablet', baseType: 'Breach Tablet', itemClass: 'Tablet', mapTier: 0 })}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={3}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )
    const tabletChip = await screen.findByTitle(/Buyout currency: Exalted or Divine/)
    // Ex/Div -> E/C/D -> All -> Ex
    fireEvent.click(tabletChip)
    fireEvent.click(tabletChip)
    fireEvent.click(tabletChip)
    expect(await screen.findByTitle(/Buyout currency: Exalted Orb/)).toBeTruthy()
    tablet1.unmount()

    render(
      <PriceCheck
        item={sampleItem({ name: 'Ritual Tablet', baseType: 'Ritual Tablet', itemClass: 'Tablet', mapTier: 0 })}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={4}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )
    expect(await screen.findByTitle(/Buyout currency: Exalted Orb/)).toBeTruthy()
  })

  it('clears the category override when cycled back to the Settings default', async () => {
    const { unmount } = render(
      <PriceCheck
        item={sampleItem()}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={1}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )

    const chip = await screen.findByTitle(/Buyout currency: Exalted or Divine/)
    // Ex/Div -> E/C/D -> All -> Ex -> Chaos -> Div -> Ex/Div
    fireEvent.click(chip)
    fireEvent.click(chip)
    fireEvent.click(chip)
    fireEvent.click(chip)
    fireEvent.click(chip)
    fireEvent.click(chip)
    expect(await screen.findByTitle(/Buyout currency: Exalted or Divine/)).toBeTruthy()
    unmount()

    // Since the override was cleared, updating the global Settings default takes effect for Waystones.
    profileDefault = 'divine'
    render(
      <PriceCheck
        item={sampleItem()}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={2}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )
    expect(await screen.findByTitle(/Buyout currency: Divine Orb/)).toBeTruthy()
  })

  it('keeps other item classes on per-item memory and Reset behavior', async () => {
    const ringA = sampleItem({ name: 'Doom Loop', baseType: 'Iron Ring', itemClass: 'Rings', mapTier: 0 })
    const ringB = sampleItem({ name: 'Gale Band', baseType: 'Ruby Ring', itemClass: 'Rings', mapTier: 0 })

    const first = render(
      <PriceCheck
        item={ringA}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={1}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )

    fireEvent.click(await screen.findByTitle(/Buyout currency: Exalted or Divine/))
    expect(await screen.findByTitle(/Buyout currency: Ex, Chaos or Divine/)).toBeTruthy()
    expect(await screen.findByText('Reset')).toBeTruthy()
    first.unmount()

    // Different Ring still opens on Settings default (not shared across Rings).
    const second = render(
      <PriceCheck
        item={ringB}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={2}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )
    expect(await screen.findByTitle(/Buyout currency: Exalted or Divine/)).toBeTruthy()
    second.unmount()

    // Re-checking Ring A restores its per-item currency and Reset reverts it.
    render(
      <PriceCheck
        item={ringA}
        statFilters={filters}
        league="Standard"
        poeVersion={2}
        sessionId={3}
        learnedDecisions={{}}
        onClose={vi.fn()}
      />,
    )
    expect(await screen.findByTitle(/Buyout currency: Ex, Chaos or Divine/)).toBeTruthy()
    fireEvent.click(await screen.findByText('Reset'))
    expect(await screen.findByTitle(/Buyout currency: Exalted or Divine/)).toBeTruthy()
  })
})
