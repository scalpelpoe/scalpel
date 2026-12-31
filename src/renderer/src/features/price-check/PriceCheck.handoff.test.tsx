// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TRADE_TOO_COMPLEX_ERROR } from '@shared/trade-errors'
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
function stubApi(settings: { tradeKeepUncheckedVisible?: boolean; tradeNeverAutoSearch?: boolean } = {}) {
  const noop = () => {}
  const api = {
    onRateLimit: () => noop,
    onTradePenalty: () => noop,
    poeCheckAuth: async () => ({ loggedIn: false }),
    checkBulkItem: vi.fn(async () => false),
    bulkExchange: vi.fn(),
    exchangeDetails: async () => null,
    uniqueTracker: async () => null,
    getSettings: async () => ({ activeProfile: { league: 'Standard' }, ...settings }),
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
    getPriceCheckOverrides: async () => ({ scopes: [], entries: [] }),
    openExternal: vi.fn(),
    tradeLinkHandoff: vi.fn(),
  }
  vi.stubGlobal('api', api)
  return api
}

function renderPriceCheck(statFilters = FILTERS, searchOnHover?: boolean) {
  return render(
    <PoeVersionProvider version={1}>
      <PriceCheck
        item={ITEM}
        statFilters={statFilters}
        searchOnHover={searchOnHover}
        league="Standard"
        poeVersion={1}
        sessionId={1}
        learnedDecisions={{}}
        onClose={() => {}}
      />
    </PoeVersionProvider>,
  )
}

/** Let the hover delay run, or not. */
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

afterEach(() => {
  // Unmount first: PriceCheck records the session through window.api on the way out.
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('PriceCheck section clearing', () => {
  it('unchecks only its section, leaving rows in place until the next search', async () => {
    const api = stubApi()
    const rune = { ...FILTERS[0], id: 'rune.res', text: 'Cold Resistance', type: 'rune' }
    renderPriceCheck([...FILTERS, rune])
    await screen.findByRole('button', { name: 'Open in Trade' })
    const clear = screen.getByRole('button', { name: 'Uncheck all in Explicits' })
    clear.focus()
    fireEvent.click(clear)
    expect(screen.getByText('Explicits')).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Uncheck all in Explicits' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: FILTERS[0].text })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: FILTERS[1].text })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: rune.text })).toBeChecked()
    expect(api.tradeSearch).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Search with changes' }))
    await screen.findByRole('button', { name: 'Open in Trade' })
    const sent = api.tradeSearch.mock.calls.at(-1) as unknown as [unknown, StatFilter[]]
    expect(sent[1].map((f) => f.enabled)).toEqual([false, false, true])
    expect(screen.queryByText('Explicits')).toBeNull()
    expect(screen.queryByText(FILTERS[0].text)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '2 more filters', expanded: false }))
    expect(screen.getByRole('checkbox', { name: FILTERS[0].text })).not.toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: FILTERS[0].text }))
    expect(screen.getByRole('button', { name: 'Uncheck all in Explicits' })).toBeVisible()
  })

  it('keeps cleared rows visible after searching when the player has requested it', async () => {
    stubApi({ tradeKeepUncheckedVisible: true })
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByRole('button', { name: 'Uncheck all in Explicits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Search with changes' }))
    await screen.findByRole('button', { name: 'Open in Trade' })
    expect(screen.getByRole('checkbox', { name: FILTERS[0].text })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: FILTERS[1].text })).not.toBeChecked()
  })

  it('restores a cleared section on Reset', async () => {
    stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByRole('button', { name: 'Uncheck all in Explicits' }))
    fireEvent.click(screen.getByText('Reset'))
    expect(screen.getByRole('checkbox', { name: FILTERS[0].text })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Uncheck all in Explicits' })).toBeVisible()
  })
})

describe('PriceCheck category bar', () => {
  it('names each category with its active filters, and drops one when its last filter is cleared', async () => {
    stubApi()
    const rune = { ...FILTERS[0], id: 'rune.res', text: 'Cold Resistance', type: 'rune' }
    const base = { ...FILTERS[0], id: 'misc.basetype', text: 'Ruby Ring', type: 'misc' }
    renderPriceCheck([base, ...FILTERS, rune])
    await screen.findByRole('button', { name: 'Open in Trade' })
    const inBar = (name: string) => screen.queryByLabelText(name)
    expect(inBar('Item 1')).not.toBeNull()
    expect(inBar('Explicits 2')).not.toBeNull()
    expect(inBar('Runes 1')).not.toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: FILTERS[0].text }))
    expect(inBar('Explicits 1')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Uncheck all in Explicits' }))
    expect(inBar('Explicits 1')).toBeNull()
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
    expect(screen.getByRole('checkbox', { name: '+80 to maximum Life' })).toBeChecked()
  })

  it('keeps a revealed section visible when its rows are unticked by default', async () => {
    stubApi()
    const rune = { ...FILTERS[0], id: 'rune.stat_res', text: '+12% to Cold Resistance', type: 'rune', enabled: false }
    renderPriceCheck([...FILTERS, rune])
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByText('1 more filter'))
    expect(screen.queryByRole('button', { name: 'Uncheck all in Runes' })).toBeNull()
    fireEvent.click(screen.getByText('+80 to maximum Life'))
    fireEvent.click(screen.getByText('Reset'))
    expect(screen.getByText('+12% to Cold Resistance')).not.toBeNull()
  })
})

describe('PriceCheck search lifecycle', () => {
  it('searches changed filters on hover by default, never an unchanged search', async () => {
    const api = stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    const again = screen.getByRole('button', { name: 'Search Again' })
    fireEvent.mouseEnter(again)
    expect(api.tradeSearch).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByText(FILTERS[0].text))
    fireEvent.mouseEnter(again)
    await waitFor(() => expect(api.tradeSearch).toHaveBeenCalledTimes(2))
    await screen.findByRole('button', { name: 'Open in Trade' })
    // The row it unticked is still there: a hover search moves nothing.
    expect(screen.getByRole('checkbox', { name: FILTERS[0].text })).not.toBeChecked()
    fireEvent.mouseEnter(again)
    await pause(250)
    expect(api.tradeSearch).toHaveBeenCalledTimes(2)
    // A click still folds it away.
    fireEvent.click(again)
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: FILTERS[0].text })).toBeNull())
  })

  it('does not search when the pointer only passes over Search', async () => {
    const api = stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByText(FILTERS[0].text))
    const search = screen.getByRole('button', { name: 'Search with changes' })
    fireEvent.mouseEnter(search)
    await pause(60)
    fireEvent.mouseLeave(search)
    await pause(250)
    expect(api.tradeSearch).toHaveBeenCalledOnce()
  })

  it('does not search when scrolling brings Search under a still pointer, until the pointer moves', async () => {
    const api = stubApi()
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    const row = screen.getByText(FILTERS[0].text)
    fireEvent.click(row)
    fireEvent.mouseMove(row, { clientX: 150, clientY: 120 })
    const search = screen.getByRole('button', { name: 'Search with changes' })
    fireEvent.mouseEnter(search, { clientX: 150, clientY: 120 })
    fireEvent.mouseMove(search, { clientX: 150, clientY: 120 })
    await pause(250)
    expect(api.tradeSearch).toHaveBeenCalledOnce()
    fireEvent.mouseMove(search, { clientX: 152, clientY: 121 })
    await waitFor(() => expect(api.tradeSearch).toHaveBeenCalledTimes(2))
  })

  it('marks old results after a change and keeps them up until the new ones land', async () => {
    const api = stubApi()
    const page = (account: string, queryId: string) => ({
      total: 1,
      queryId,
      remainingIds: [],
      listings: [{ id: account, account, price: null, online: true, instantBuyout: false } as unknown as Listing],
    })
    let land = (_r: ReturnType<typeof page>): void => {}
    api.tradeSearch
      .mockResolvedValueOnce(page('Old seller', 'old'))
      .mockImplementationOnce(() => new Promise((resolve) => (land = resolve)))
    renderPriceCheck()
    await screen.findByText('Old seller')
    const label = 'Results from before your change'
    expect(screen.queryByText(label)).toBeNull()
    fireEvent.click(screen.getByText(FILTERS[0].text))
    expect(screen.getByText(label)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Search with changes' }))
    expect(screen.getByText('Old seller')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open in Trade' })).toBeNull()
    await act(async () => land(page('New seller', 'new')))
    expect(screen.getByText('New seller')).toBeInTheDocument()
    expect(screen.queryByText('Old seller')).toBeNull()
    expect(screen.queryByText(label)).toBeNull()
  })

  it('waits for the first manual search even when hover is on', async () => {
    const api = stubApi({ tradeNeverAutoSearch: true })
    renderPriceCheck(FILTERS, true)
    await act(async () => {})
    const search = screen.getByRole('button', { name: 'Search Trade' })
    fireEvent.mouseEnter(search)
    expect(api.tradeSearch).not.toHaveBeenCalled()
    fireEvent.click(search)
    await screen.findByRole('button', { name: 'Open in Trade' })
    fireEvent.click(screen.getByText(FILTERS[0].text))
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Search with changes' }))
    await waitFor(() => expect(api.tradeSearch).toHaveBeenCalledTimes(2))
  })

  it('waits for activation with hover off and drops stale results and links after failure', async () => {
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
    renderPriceCheck(FILTERS, false)
    await screen.findByText('Original seller')
    fireEvent.click(screen.getByText('+80 to maximum Life'))
    const again = screen.getByRole('button', { name: 'Search with changes' })
    fireEvent.mouseEnter(again)
    await pause(250)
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

  it('keeps the opening warrant results when the automatic narrowing search fails', async () => {
    const api = stubApi()
    api.tradeSearch
      .mockResolvedValueOnce({
        total: 5000,
        queryId: 'broad',
        remainingIds: [],
        listings: [
          {
            id: 'one',
            account: 'Broad seller',
            price: { amount: 42, currency: 'chaos' },
            online: true,
            instantBuyout: false,
            itemData: { explicitMods: [], implicitMods: [], mercenarySkills: [{ name: 'Bladefall', supports: [] }] },
          } as unknown as Listing,
        ],
      })
      .mockRejectedValueOnce(new Error('Trade unavailable'))
    const row = { value: null, min: null, max: null, type: 'mercenary' }
    renderPriceCheck([
      { ...row, id: 'mercenary.skill_1', text: 'Bladefall', enabled: true },
      {
        ...row,
        id: 'mercenary.support_1',
        text: 'Echo (Tier: 1)',
        enabled: false,
        mercenarySkillId: 'mercenary.skill_1',
      },
    ])
    expect(await screen.findByRole('alert')).toHaveTextContent('Trade unavailable')
    expect(api.tradeSearch).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Broad seller')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Open in Trade'))
    expect(api.openExternal).toHaveBeenCalledWith(expect.stringContaining('broad'))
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

describe('PriceCheck empty result', () => {
  it('loosens the ticked values and searches again', async () => {
    const api = stubApi()
    renderPriceCheck()
    expect(await screen.findByText('No listings match both stats')).toBeVisible()
    const loosen = await screen.findByRole('button', { name: 'Loosen values by 20%' })
    fireEvent.click(loosen)
    await screen.findByRole('button', { name: 'Open in Trade' })
    expect(api.tradeSearch).toHaveBeenCalledTimes(2)
    const sent = api.tradeSearch.mock.calls.at(-1) as unknown as [unknown, StatFilter[]]
    expect(sent[1].map((f) => f.min)).toEqual([64, 32])
  })

  it('includes in-person sellers, then stops offering them', async () => {
    const api = stubApi()
    renderPriceCheck()
    fireEvent.click(await screen.findByRole('button', { name: /Include in-person sellers/ }))
    await screen.findByRole('button', { name: 'Open in Trade' })
    const sent = api.tradeSearch.mock.calls.at(-1) as unknown as [unknown, unknown, { statusOption: string }]
    expect(sent[2].statusOption).toBe('available')
    expect(screen.queryByRole('button', { name: /Include in-person sellers/ })).toBeNull()
    // The results match what is selected, so hovering Search has nothing to do.
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Search Again' }))
    expect(api.tradeSearch).toHaveBeenCalledTimes(2)
  })
})

describe('PriceCheck trade timeout', () => {
  it('locks Search with the time left, then unlocks it', async () => {
    const api = stubApi()
    let penalize = (_until: number): void => {}
    Object.assign(api, {
      onTradePenalty: (cb: (until: number) => void) => {
        penalize = cb
        return () => {}
      },
    })
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    vi.useFakeTimers()
    try {
      act(() => penalize(Date.now() + 45_000))
      const locked = screen.getByRole('button', { name: 'Search again in 0:45' })
      expect(locked).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Loosen values by 10%' })).toBeDisabled()
      fireEvent.click(screen.getByText(FILTERS[0].text))
      fireEvent.mouseEnter(locked)
      expect(api.tradeSearch).toHaveBeenCalledOnce()
      act(() => vi.advanceTimersByTime(20_000))
      expect(locked).toHaveTextContent('Search again in 0:25')
      act(() => vi.advanceTimersByTime(25_000))
      expect(screen.getByRole('button', { name: 'Search with changes' })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('PriceCheck login during a timeout', () => {
  it.each([
    ['unlocks Search after logging in', true],
    ['stays locked when the login window is closed', false],
  ])('%s', async (_name, loggedIn) => {
    let penalize = (_until: number): void => {}
    let auth = { loggedIn: false }
    Object.assign(stubApi(), {
      onTradePenalty: (cb: (until: number) => void) => {
        penalize = cb
        return () => {}
      },
      poeCheckAuth: async () => auth,
      poeLogin: async () => {
        auth = { loggedIn }
      },
    })
    renderPriceCheck()
    await screen.findByRole('button', { name: 'Open in Trade' })
    act(() => penalize(Date.now() + 45_000))
    fireEvent.click(screen.getByRole('button', { name: 'Log in to the trade site' }))
    await act(async () => {})
    if (loggedIn) expect(screen.getByRole('button', { name: 'Search Again' })).toBeEnabled()
    else expect(screen.getByRole('button', { name: /Search again in/ })).toBeDisabled()
  })
})

describe('PriceCheck search too complex for a guest', () => {
  it.each([
    ['searches again after logging in', true],
    ['does not search when the login window is closed', false],
  ])('%s', async (_name, loggedIn) => {
    let auth = { loggedIn: false }
    const api = Object.assign(stubApi(), {
      poeCheckAuth: async () => auth,
      poeLogin: async () => {
        auth = { loggedIn }
      },
    })
    api.tradeSearch.mockRejectedValueOnce(
      new Error(`Error invoking remote method 'trade-search': Error: ${TRADE_TOO_COMPLEX_ERROR}`),
    )
    renderPriceCheck()
    fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
    await act(async () => {})
    expect(api.tradeSearch).toHaveBeenCalledTimes(loggedIn ? 2 : 1)
    if (loggedIn) expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull()
    else expect(screen.getByRole('button', { name: 'Log in' })).toBeVisible()
  })

  it('shows other errors as text', async () => {
    const api = stubApi()
    api.tradeSearch.mockRejectedValueOnce(new Error('Rate limited'))
    renderPriceCheck()
    expect(await screen.findByRole('alert')).toHaveTextContent('Rate limited')
    expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull()
  })

  it('shows the login card under a warrant support that searched item-wide', async () => {
    const api = stubApi()
    api.tradeSearch.mockImplementation(async () => ({
      total: 1,
      listings: [],
      queryId: 'Ab12cD',
      remainingIds: [],
      loginRequiredMercenaryIds: [FILTERS[0].id],
    }))
    renderPriceCheck()
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeVisible()
  })
})

describe('PriceCheck trade handoff', () => {
  it('sends the filters that were searched, not later edits', async () => {
    const api = stubApi()
    renderPriceCheck()
    const open = await screen.findByRole('button', { name: 'Open in Trade' })
    expect(api.tradeSearch).toHaveBeenCalledOnce()

    const life = screen.getByText('+80 to maximum Life')
    const ticked = () =>
      screen.getByRole('checkbox', { name: '+80 to maximum Life' }).getAttribute('aria-checked') === 'true'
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
