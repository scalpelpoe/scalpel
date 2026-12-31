// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PoeItem, RuntimeSettings } from '@shared/types'
import { PriceCheck } from './PriceCheck'
import type { StatFilter } from './types'

vi.mock('../../shared/use-auth', () => ({
  useAuth: () => ({ auth: { loggedIn: true }, loggedIn: true, login: vi.fn() }),
}))

// Two unidentified Diamonds of the same item level parse to the same item.
const unidDiamond = (): PoeItem =>
  ({
    itemClass: 'Jewels',
    rarity: 'Unique',
    name: 'Diamond',
    baseType: 'Diamond',
    itemLevel: 80,
    quality: 0,
    sockets: '',
    corrupted: false,
    identified: false,
    stackSize: 1,
    influence: [],
    explicits: [],
    implicits: [],
    enchants: [],
    imbues: [],
  }) as unknown as PoeItem

const filters: StatFilter[] = [
  { id: 'misc.basetype', text: 'Diamond', value: null, min: null, max: null, enabled: true, type: 'misc' },
]

const candidates = [
  { name: 'From Nothing', chaosValue: 50 },
  { name: 'Against the Darkness', chaosValue: 20 },
]

const checkDiamond = (sessionId: number) =>
  render(
    <PriceCheck
      item={unidDiamond()}
      statFilters={filters}
      league="Standard"
      poeVersion={2}
      sessionId={sessionId}
      learnedDecisions={{}}
      unidCandidates={candidates}
      onClose={vi.fn()}
    />,
  )

describe('PriceCheck unidentified unique candidates', () => {
  let tradeSearch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStorage.clear()
    tradeSearch = vi.fn(async () => ({ total: 0, listings: [] }))
    ;(window as unknown as { api: Partial<typeof window.api> }).api = {
      getSettings: vi.fn(
        async () =>
          ({
            poeVersion: 2,
            tradeStatus: 'securable',
            tradeDefaultListedTime: '',
            activeProfile: { tradePriceOption: 'exalted_divine' },
          }) as unknown as RuntimeSettings,
      ),
      checkBulkItem: vi.fn(async () => false),
      getPriceCheckOverrides: vi.fn(async () => ({ scopes: [], entries: [] })),
      exchangeDetails: vi.fn(async () => null),
      uniqueTracker: vi.fn(async () => null),
      onRateLimit: vi.fn(() => () => {}),
      onTradePenalty: vi.fn(() => () => {}),
      recordPrefObservation: vi.fn(),
      tradeSearch: tradeSearch as unknown as typeof window.api.tradeSearch,
    }
  })

  it('asks again for the next unidentified item instead of reusing the last pick', async () => {
    const first = checkDiamond(1)
    // The settled defaults render the buyout chip; pick only after that.
    await screen.findByTitle(/Buyout currency: Exalted or Divine/)
    fireEvent.click(screen.getByText('From Nothing'))
    await waitFor(() => expect(tradeSearch).toHaveBeenCalledTimes(1))
    first.unmount()

    checkDiamond(2)
    await screen.findByTitle(/Buyout currency: Exalted or Divine/)
    // Picked = the hero takes the unique's name, so it shows twice (header + tile).
    expect(screen.getAllByText('From Nothing')).toHaveLength(1)
    expect(tradeSearch).toHaveBeenCalledTimes(1)
  })
})
