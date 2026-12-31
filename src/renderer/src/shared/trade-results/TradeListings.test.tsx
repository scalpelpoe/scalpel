// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { TradeActionResult } from '@shared/types'
import type { Listing } from '../trade-types'
import { type TradeActionStatus, TradeListings } from './TradeListings'
import { buildModSearch } from './listing-mods'
import { ModLine } from './ModLine'
import { PoeVersionProvider } from '../poe-version-context'

const LISTING: Listing = {
  id: 'listing-1',
  price: { amount: 3, currency: 'divine' },
  account: 'Seller#1',
  online: true,
  instantBuyout: true,
}

function renderListing(listing: Listing, answers: TradeActionResult[]) {
  const visitHideout = vi.fn(async () => answers.shift() ?? { status: 'success' })
  const whisperSeller = vi.fn(async () => answers.shift() ?? { status: 'success' })
  Object.assign(window, { api: { visitHideout, whisperSeller } })
  function Host(): JSX.Element {
    const [actionStatus, setActionStatus] = useState<Record<string, TradeActionStatus>>({})
    const [mountKey, setMountKey] = useState(0)
    return (
      <>
        <button type="button" onClick={() => setMountKey((k) => k + 1)}>
          remount
        </button>
        <TradeListings
          key={mountKey}
          listings={[listing]}
          total={1}
          itemClass="Rings"
          itemName="Test Ring"
          itemRarity="Rare"
          expandedListing={null}
          setExpandedListing={() => {}}
          priceChipMinWidth={64}
          loggedIn
          actionStatus={actionStatus}
          setActionStatus={setActionStatus}
          queryId="query-1"
          league="Standard"
        />
      </>
    )
  }
  render(<Host />)
  return { visitHideout, whisperSeller }
}

describe('TradeListings modifier display', () => {
  afterEach(cleanup)

  it('highlights a rune contributing to a total and only hides its Bonded bonuses on request', () => {
    const rune = '+18% to Fire Resistance'
    const bonded = ['Bonded: +20 to maximum Life', 'Bonded: +20 to maximum Mana']
    const itemData = {
      runeMods: [rune, ...bonded],
      modStatIds: { rune: { [rune]: 'rune.fire' } },
    }
    const modSearch = buildModSearch([
      {
        id: 'pseudo.pseudo_total_elemental_resistance',
        type: 'pseudo',
        text: 'Total Elemental Resistance: 118',
        value: 118,
        min: 100,
        max: null,
        enabled: true,
        weightFilters: [{ id: 'rune.fire' }],
      },
    ])
    const props = {
      listings: [{ ...LISTING, itemData }],
      modSearch,
      modHighlight: 'searched' as const,
      expandedListing: LISTING.id,
      setExpandedListing: () => {},
      total: 1,
      itemClass: 'Boots',
      itemName: 'Cavalry Boots',
      itemRarity: 'Rare',
      priceChipMinWidth: 64,
      queryId: 'query-1',
      league: 'Standard',
    }
    const { rerender } = render(<TradeListings {...props} />)
    expect(screen.getByTitle('Included in this search').textContent).toBe(rune)
    expect(screen.getByTitle('Included in this search').style.background).not.toBe('')
    for (const text of bonded) expect(screen.getByText(text).parentElement?.style.background).toBe('')
    rerender(<TradeListings {...props} hideBondedMods />)
    expect(screen.queryAllByText(/^Bonded:/)).toHaveLength(0)
    expect(screen.getByTitle('Included in this search').textContent).toBe(rune)
    rerender(<TradeListings {...props} hideBondedMods={false} />)
    expect(screen.getAllByText(/^Bonded:/)).toHaveLength(2)
  })

  it.each(['default', 'open-all'] as const)('shows the comparison and keeps the tier hover in %s', (resultsView) => {
    const modSearch = buildModSearch([
      {
        id: 'explicit.fire',
        type: 'explicit',
        text: '+44% to Fire Resistance',
        value: 44,
        min: 40,
        max: null,
        enabled: true,
      },
    ])
    const itemData = {
      explicitMods: ['+47% to Fire Resistance', '+54 to maximum Life'],
      modTiers: { '+54 to maximum Life': { tier: 'P5', name: 'Healthy', ranges: '50-59' } },
    }
    render(
      <TradeListings
        listings={[{ ...LISTING, itemData }]}
        modSearch={modSearch}
        modHighlight="unsearched"
        resultsView={resultsView}
        expandedListing={resultsView === 'default' ? LISTING.id : null}
        setExpandedListing={() => {}}
        total={1}
        itemClass="Rings"
        itemName="Test Ring"
        itemRarity="Rare"
        priceChipMinWidth={64}
        queryId="query-1"
        league="Standard"
      />,
    )
    expect(screen.getByRole('img', { name: 'Better roll than your item (44)' })).toBeTruthy()
    const extra = screen.getByTitle('Not included in this search')
    expect(extra.textContent).toContain('+54 to maximum Life')
    fireEvent.mouseEnter(extra)
    expect(screen.getByText(/Prefix "Healthy"/).style.opacity).toBe('1')
  })
})

describe('TradeListings item levels', () => {
  afterEach(cleanup)

  it.each([
    [{ ilvl: 82, requiredLevel: 65 }, 'Steelmail Gauntlets (iLvl 82, Req. Level 65)'],
    [{ ilvl: 82 }, 'Steelmail Gauntlets (iLvl 82)'],
    [{ requiredLevel: 65 }, 'Steelmail Gauntlets (Req. Level 65)'],
    [{}, 'Steelmail Gauntlets'],
  ])('shows the levels a listing has: %o', (levels, expected) => {
    render(
      <TradeListings
        listings={[{ ...LISTING, itemData: { name: 'Blood Fist', baseType: 'Steelmail Gauntlets', ...levels } }]}
        expandedListing={LISTING.id}
        setExpandedListing={() => {}}
        total={1}
        itemClass="Gloves"
        itemName="Dusk Paw"
        itemRarity="Rare"
        priceChipMinWidth={64}
        queryId="query-1"
        league="Standard"
      />,
    )
    expect(screen.getByText(/^Steelmail Gauntlets/).textContent?.trim()).toBe(expected)
  })
})

describe('TradeListings socketed runes', () => {
  afterEach(cleanup)

  it('shows the rune in its socket, its matching effect on hover, and still expands on click', async () => {
    const rune = {
      name: 'Perfect Iron Rune',
      socketedIcon: 'socketed.png',
      mods: ['Martial Weapon: 20% increased Physical Damage', 'Armour: 20% increased Armour'],
      bondedMods: ['Bonded:', 'Armour:', '+20 to maximum Life'],
    }
    const setExpandedListing = vi.fn()
    const props = {
      listings: [{ ...LISTING, icon: 'art.png', itemData: { sockets: [{ group: 0, sColour: '', rune }] } }],
      total: 1,
      itemClass: 'Boots',
      itemName: 'Test Boots',
      itemRarity: 'Rare',
      expandedListing: null,
      setExpandedListing,
      priceChipMinWidth: 64,
      queryId: 'query-1',
      league: 'Standard',
    }
    const { rerender } = render(<TradeListings {...props} />, {
      wrapper: ({ children }) => <PoeVersionProvider version={2}>{children}</PoeVersionProvider>,
    })
    const art = screen.getByRole('img', { name: rune.name })
    fireEvent.mouseEnter(art)
    const tip = await screen.findByTestId('hover-tooltip')
    expect(tip.textContent).toBe('Perfect Iron Rune20% increased ArmourBonded: +20 to maximum Life')
    rerender(<TradeListings {...props} hideBondedMods />)
    expect(tip.textContent).toBe('Perfect Iron Rune20% increased Armour')
    fireEvent.click(art)
    expect(setExpandedListing).toHaveBeenCalledWith(LISTING.id)
  })
})

describe('ModLine highlight', () => {
  afterEach(cleanup)
  const roll = { direction: 'up', original: 44 } as const

  it.each([
    [undefined, []],
    ['none', []],
    ['searched', ['matched', 'roll']],
    ['unsearched', ['extra']],
  ] as const)('%s tints %j', (highlight, tinted) => {
    render(
      <>
        <ModLine text="extra" color="#fff" comparison="extra" highlight={highlight} />
        <ModLine text="matched" color="#fff" comparison="matched" highlight={highlight} />
        <ModLine text="roll" color="#fff" comparison={roll} highlight={highlight} />
        <ModLine text="unknown" color="#fff" highlight={highlight} />
      </>,
    )
    const names = ['extra', 'matched', 'roll', 'unknown']
    expect(names.filter((n) => screen.getByText(n).parentElement?.style.background)).toEqual([...tinted])
  })
})

describe('TradeListings trade action button', () => {
  afterEach(cleanup)

  it('asks for a second click when the listing is in demand, then shows success', async () => {
    const { visitHideout } = renderListing(LISTING, [{ status: 'in-demand' }, { status: 'success' }])
    fireEvent.click(screen.getByRole('button', { name: 'Travel to Hideout' }))
    const again = await screen.findByRole('button', { name: 'In demand: click again' })
    fireEvent.click(again)
    await screen.findByRole('button', { name: 'Success' })
    expect(visitHideout).toHaveBeenCalledTimes(2)
    expect(visitHideout).toHaveBeenCalledWith('query-1', 'listing-1', 'Standard')
  })

  it('shows why it failed in the row', async () => {
    renderListing(LISTING, [{ status: 'failed', message: 'Resource not found' }])
    fireEvent.click(screen.getByRole('button', { name: 'Travel to Hideout' }))
    await screen.findByRole('button', { name: 'Failed' })
    expect(screen.getByText('Resource not found')).toBeVisible()
  })

  it('keeps the failure reason when the list remounts', async () => {
    renderListing(LISTING, [{ status: 'failed', message: 'Resource not found' }])
    fireEvent.click(screen.getByRole('button', { name: 'Travel to Hideout' }))
    await screen.findByRole('button', { name: 'Failed' })
    fireEvent.click(screen.getByRole('button', { name: 'remount' }))
    expect(screen.getByText('Resource not found')).toBeVisible()
  })

  it('whispers in-person listings', async () => {
    const { whisperSeller, visitHideout } = renderListing({ ...LISTING, instantBuyout: false }, [])
    fireEvent.click(screen.getByRole('button', { name: 'Whisper' }))
    await screen.findByRole('button', { name: 'Whisper Sent' })
    await waitFor(() => expect(whisperSeller).toHaveBeenCalledTimes(1))
    expect(visitHideout).not.toHaveBeenCalled()
  })
})

describe('TradeListings footer', () => {
  afterEach(cleanup)
  const show = (props: { onLoadMore?: () => void; loadingMore?: boolean }) =>
    render(
      <TradeListings
        listings={[LISTING]}
        total={143}
        itemClass="Rings"
        itemName="Test Ring"
        itemRarity="Rare"
        expandedListing={null}
        setExpandedListing={() => {}}
        priceChipMinWidth={64}
        queryId="query-1"
        league="Standard"
        {...props}
      />,
    )

  it('puts the count on the Load more button', () => {
    const onLoadMore = vi.fn()
    show({ onLoadMore })
    fireEvent.click(screen.getByRole('button', { name: 'Load more (1 of 143)' }))
    expect(onLoadMore).toHaveBeenCalledOnce()
  })

  it('shows only the count when there is nothing left to load', () => {
    show({})
    expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull()
    expect(screen.getByText('Showing 1 of 143 results')).toBeVisible()
  })
})

describe('TradeListings own listing', () => {
  afterEach(cleanup)
  const show = (ownAccount?: string) =>
    render(
      <TradeListings
        listings={[
          { ...LISTING, id: 'mine', account: 'Seller#1111' },
          { ...LISTING, id: 'theirs', account: 'Seller#2222' },
        ]}
        total={2}
        itemClass="Rings"
        itemName="Test Ring"
        itemRarity="Rare"
        expandedListing={null}
        setExpandedListing={() => {}}
        priceChipMinWidth={64}
        loggedIn
        ownAccount={ownAccount}
        queryId="query-1"
        league="Standard"
      />,
    )

  it('marks only the exact account and offers no trade action on it', () => {
    show('seller#1111')
    expect(screen.getAllByText('Yours')).toHaveLength(1)
    expect(screen.getByText('Yours').parentElement).toHaveTextContent('Seller#1111')
    expect(screen.getAllByRole('button', { name: 'Travel to Hideout' })).toHaveLength(1)
  })

  it('marks nothing without a login', () => {
    show(undefined)
    expect(screen.queryByText('Yours')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Travel to Hideout' })).toHaveLength(2)
  })
})
