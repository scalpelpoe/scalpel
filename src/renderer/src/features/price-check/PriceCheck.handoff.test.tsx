// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { PoeItem } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PoeVersionProvider } from '../../shared/poe-version-context'
import { PriceCheck } from './PriceCheck'
import type { Listing, StatFilter } from './types'

const ITEM = {
  itemClass: 'Rings',
  rarity: 'Rare',
  name: 'Doom Loop',
  baseType: 'Ruby Ring',
  mapTier: 0,
  itemLevel: 84,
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
  stackSize: 0,
  influence: [],
  explicits: ['+80 to maximum Life', '+40% to Fire Resistance'],
  implicits: [],
  enchants: [],
  imbues: [],
} as PoeItem

const FILTERS: StatFilter[] = [
  {
    id: 'explicit.stat_life',
    text: '+80 to maximum Life',
    value: 80,
    min: 80,
    max: null,
    enabled: true,
    type: 'explicit',
  },
  {
    id: 'explicit.stat_fire',
    text: '+40% to Fire Resistance',
    value: 40,
    min: 40,
    max: null,
    enabled: true,
    type: 'explicit',
    learned: true,
  },
]

/** The preload's surface, stubbed the way .storybook/preview.tsx does: no-ops plus the few calls that need data. */
function stubApi() {
  const noop = () => {}
  const api = {
    onRateLimit: () => noop,
    onTradePenalty: () => noop,
    poeCheckAuth: async () => ({ loggedIn: false }),
    checkBulkItem: vi.fn(async () => false),
    bulkExchange: vi.fn(),
    exchangeDetails: async () => null,
    uniqueTracker: async () => null,
    getSettings: async () => ({ activeProfile: { league: 'Standard' } }),
    tradeSearch: vi.fn(
      async (): Promise<{
        total: number
        listings: Listing[]
        queryId: string
        remainingIds: string[]
        sentFilterIndexes?: number[]
      }> => ({
        total: 1,
        listings: [],
        queryId: 'Ab12cD',
        remainingIds: [],
        sentFilterIndexes: [0, 1],
      }),
    ),
    recordPrefObservation: noop,
    setLearnedPreference: noop,
    unsetLearnedPreference: noop,
    openExternal: vi.fn(),
    tradeLinkHandoff: vi.fn(),
  }
  vi.stubGlobal('api', api)
  return api
}

function renderPriceCheck(statFilters = FILTERS) {
  return render(
    <PoeVersionProvider version={1}>
      <PriceCheck
        item={ITEM}
        statFilters={statFilters}
        league="Standard"
        poeVersion={1}
        sessionId={1}
        learnedDecisions={{}}
        onClose={() => {}}
      />
    </PoeVersionProvider>,
  )
}

afterEach(() => {
  // Unmount first: PriceCheck records the session through window.api on the way out.
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('PriceCheck section chevrons', () => {
  it('keeps active filters in a collapsed section across a search and a reopen', async () => {
    const api = stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    const label = () => screen.getByRole('button', { name: /^Explicits/ })
    expect(label().getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(label())
    expect(label().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('+80 to maximum Life')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^Search/ }))
    await act(async () => {})
    const sent = api.tradeSearch.mock.calls.at(-1) as unknown as [unknown, StatFilter[]]
    expect(sent[1].map((f) => f.enabled)).toEqual([true, true])
    expect(label()).toHaveTextContent('2')

    fireEvent.click(label())
    expect(screen.getByRole('checkbox', { name: '+80 to maximum Life' })).toBeChecked()
  })

  it('clears only the named section and returns focus to its disclosure', async () => {
    const api = stubApi()
    const rune = { ...FILTERS[0], id: 'rune.res', text: 'Cold Resistance', type: 'rune' }
    renderPriceCheck([...FILTERS, rune])
    await screen.findByRole('button', { name: 'Open in Trade' })
    const label = screen.getByRole('button', { name: /^Explicits/ })
    fireEvent.click(label)
    const clear = screen.getByRole('button', { name: 'Clear Explicits' })
    clear.focus()
    fireEvent.click(clear)
    expect(label).toHaveFocus()
    expect(label).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Clear Explicits' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: rune.text })).toBeChecked()
    fireEvent.click(screen.getByText('Search Again'))
    await act(async () => {})
    const sent = api.tradeSearch.mock.calls.at(-1) as unknown as [unknown, StatFilter[]]
    expect(sent[1].map((f) => f.enabled)).toEqual([false, false, true])
    fireEvent.click(label)
    expect(screen.getByRole('checkbox', { name: '+80 to maximum Life' })).not.toBeChecked()
  })

  it('reveals collapsed sections through the more filters button without changing selections', async () => {
    stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByRole('button', { name: /^Explicits/ }))
    fireEvent.click(screen.getByRole('button', { name: '2 more filters', expanded: false }))
    expect(screen.getByRole('checkbox', { name: '+80 to maximum Life' })).toBeChecked()
    expect(screen.getByRole('button', { name: /^Explicits/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('reopens a collapsed section when Reset ticks its rows', async () => {
    stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByRole('button', { name: /^Explicits/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear Explicits' }))
    fireEvent.click(screen.getByText('Reset'))
    expect(screen.getByText('+80 to maximum Life').previousElementSibling?.textContent).toBe('\u2713')
  })
})

describe('PriceCheck unused filters', () => {
  it('hides an unticked rune the same way after a search and after "hide unused"', async () => {
    stubApi()
    const rune = { ...FILTERS[0], id: 'rune.stat_res', text: '+12% to Cold Resistance', type: 'rune', enabled: false }
    renderPriceCheck([...FILTERS, rune])
    await screen.findByRole('button', { name: 'Open in Trade' })
    const runeRow = () => screen.queryByText('+12% to Cold Resistance')
    expect(runeRow()).toBeNull()

    fireEvent.click(screen.getByText('1 more filter'))
    expect(runeRow()).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /hide unused/i, expanded: true }))
    expect(runeRow()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^Search/ }))
    await act(async () => {})
    expect(runeRow()).toBeNull()
  })
})

describe('PriceCheck Reset', () => {
  it('brings back rows that a search hid while they were unticked', async () => {
    stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByText('+80 to maximum Life'))
    fireEvent.click(screen.getByRole('button', { name: /^Search/ }))
    await act(async () => {})
    expect(screen.queryByText('+80 to maximum Life')).toBeNull()

    fireEvent.click(screen.getByText('Reset'))
    expect(screen.getByText('+80 to maximum Life').previousElementSibling?.textContent).toBe('\u2713')
  })

  it('reopens a collapsed section whose rows are unticked by default', async () => {
    stubApi()
    const rune = { ...FILTERS[0], id: 'rune.stat_res', text: '+12% to Cold Resistance', type: 'rune', enabled: false }
    renderPriceCheck([...FILTERS, rune])
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByText('1 more filter'))
    fireEvent.click(screen.getByRole('button', { name: /^Runes/ }))
    fireEvent.click(screen.getByText('+80 to maximum Life'))
    fireEvent.click(screen.getByText('Reset'))
    expect(screen.getByText('+12% to Cold Resistance')).not.toBeNull()
  })
})

describe('PriceCheck search lifecycle', () => {
  it('waits for activation after edits and drops stale results and links after failure', async () => {
    const api = stubApi()
    api.tradeSearch
      .mockResolvedValueOnce({
        total: 1,
        queryId: 'old',
        remainingIds: [],
        listings: [
          {
            id: 'one',
            account: 'Original seller',
            price: { amount: 42, currency: 'chaos' },
            online: true,
            instantBuyout: false,
          },
        ],
      })
      .mockRejectedValueOnce(new Error('Trade unavailable'))
    renderPriceCheck()
    await screen.findByText('Original seller')
    fireEvent.click(screen.getByText('+80 to maximum Life'))
    const again = screen.getByRole('button', { name: 'Search Again' })
    fireEvent.mouseEnter(again)
    expect(api.tradeSearch).toHaveBeenCalledOnce()
    fireEvent.click(again)
    expect(await screen.findByRole('alert')).toHaveTextContent('Trade unavailable')
    expect(screen.queryByText('Original seller')).toBeNull()
    expect(screen.queryByText('Open in Trade')).toBeNull()
    fireEvent.click(again)
    fireEvent.click(await screen.findByText('Open in Trade'))
    expect(api.openExternal).toHaveBeenCalledWith(expect.stringContaining('Ab12cD'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('also retires a previous bulk search when a retry fails', async () => {
    const api = stubApi()
    api.checkBulkItem.mockResolvedValue(true)
    api.bulkExchange
      .mockResolvedValueOnce({
        total: 1,
        queryId: 'bulk',
        listings: [{ id: 'a', ratio: 2, pay: { currency: 'chaos' }, stock: 3, account: 'Bulk seller' }],
      })
      .mockRejectedValueOnce(new Error('Exchange unavailable'))
    renderPriceCheck()
    await screen.findByText('Bulk seller')
    fireEvent.click(screen.getByRole('button', { name: 'Search Again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Exchange unavailable')
    expect(screen.queryByText('Bulk seller')).toBeNull()
    expect(screen.queryByText('Open in Trade')).toBeNull()
  })
})

describe('PriceCheck trade handoff', () => {
  it('sends the filters that were searched, not later edits', async () => {
    const api = stubApi()
    renderPriceCheck()
    const open = await screen.findByRole('button', { name: 'Open in Trade' })
    expect(api.tradeSearch).toHaveBeenCalledOnce()

    const life = screen.getByText('+80 to maximum Life')
    // The row's checkbox sits just before its text and shows a check mark while ticked.
    const ticked = () => life.previousElementSibling?.textContent === '\u2713'
    expect(ticked()).toBe(true)
    fireEvent.click(life)
    await act(async () => {})
    expect(ticked()).toBe(false)
    fireEvent.click(open)

    expect(api.tradeLinkHandoff).toHaveBeenCalledWith({
      game: 'poe1',
      slug: 'Ab12cD',
      name: 'Doom Loop',
      baseType: 'Ruby Ring',
      rarity: 'Rare',
      filters: [
        { text: '+80 to maximum Life', min: 80, max: null, learned: false },
        { text: '+40% to Fire Resistance', min: 40, max: null, learned: true },
      ],
    })
    expect(api.openExternal).toHaveBeenCalledWith(expect.stringContaining('/trade/search/Standard/Ab12cD'))
    expect(api.tradeLinkHandoff.mock.invocationCallOrder[0]).toBeLessThan(api.openExternal.mock.invocationCallOrder[0])
  })

  it('lists only the rows the search result says it sent', async () => {
    const api = stubApi()
    api.tradeSearch.mockImplementation(async () => ({
      total: 1,
      listings: [],
      queryId: 'Ab12cD',
      remainingIds: [],
      sentFilterIndexes: [1],
    }))
    renderPriceCheck()
    fireEvent.click(await screen.findByRole('button', { name: 'Open in Trade' }))
    expect(api.tradeLinkHandoff).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [{ text: '+40% to Fire Resistance', min: 40, max: null, learned: true }] }),
    )
  })

  it('sends no filters when the search result has no sent indexes', async () => {
    const api = stubApi()
    api.tradeSearch.mockImplementation(async () => ({ total: 1, listings: [], queryId: 'Ab12cD', remainingIds: [] }))
    renderPriceCheck()
    fireEvent.click(await screen.findByRole('button', { name: 'Open in Trade' }))
    expect(api.tradeLinkHandoff).toHaveBeenCalledWith(expect.objectContaining({ slug: 'Ab12cD', filters: [] }))
  })

  it('still opens the trade site when the handoff throws', async () => {
    const api = stubApi()
    api.tradeLinkHandoff.mockImplementation(() => {
      throw new Error('no link')
    })
    renderPriceCheck()
    fireEvent.click(await screen.findByRole('button', { name: 'Open in Trade' }))
    expect(api.openExternal).toHaveBeenCalledOnce()
  })
})
