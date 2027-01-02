// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import poe2 from '../../test/fixtures/poe2/fetch-response.json'
import type { SearchedTiersRequest } from '../background/mod-tiers'
import { fixtureRows, location1, makeCtx, tick } from '../content/test-helpers'
import { normalizeListing, type RawListing } from '../listings/normalize'
import type { SearchedTiers } from '../mod-tiers/searched'
import { bundledSelectors } from '../site/selectors'
import { createTierBadges } from './tier-badges'

const MANA = 'explicit.stat_1050105434' // +75, P6 [21-24] + P8 [35-54]
const CAST = 'explicit.stat_2891184298' // 21%, S4 [19-21]
const BASE = 'Galvanic Wand'

const all = (poe2.result as unknown as RawListing[]).map((r) => normalizeListing(r))
const at = all.findIndex((l) => l.item.baseType === BASE)
const listing = all[at]
const ctx = (min: number, game: 'poe1' | 'poe2' = 'poe2', ...ids: string[]) =>
  makeCtx({
    location: { ...location1, game },
    selectors: bundledSelectors.games.poe2,
    searchQuery: {
      stats: [{ type: 'and', filters: (ids.length ? ids : [CAST]).map((id) => ({ id, value: { min } })) }],
    },
  })()
const ladder = (limit: number, wanted: number, ...rolls: Array<[number, number]>) => ({
  limit,
  isLowBest: false,
  ladders: [{ wanted, rolls: rolls.map(([min, max]) => ({ min, max })) }],
})
const castT3: SearchedTiers = { [BASE]: { [CAST]: ladder(21, 3, [21, 24], [19, 21]) } }

function setup(reply: SearchedTiers | null) {
  const ask = vi.fn(async (_: SearchedTiersRequest): Promise<SearchedTiers | null> => reply)
  const { rows } = fixtureRows('poe2', all.length)
  const row = rows[at]
  const e = createTierBadges({
    getTierContext: async () => ({ [listing.id]: { [CAST]: { count: 8 } } }),
    askSearchedTiers: ask,
  })
  const show = async (c = ctx(21)) => {
    e.cleanup?.(row)
    await e.prepare?.(c)
    e.apply(row, listing, c)
    await tick()
  }
  const marked = () => [...row.querySelectorAll('[data-st-below-tier]')]
  const title = () => marked()[0]?.querySelector('[data-st-tier]')?.getAttribute('title')
  return { ask, row, e, show, marked, title }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('mods below the searched tier', () => {
  it('marks the line and says which tier was searched for', async () => {
    const { ask, show, marked, title } = setup(castT3)
    await show()
    expect(ask).toHaveBeenCalledWith({
      type: 'searchedTiers',
      game: 'poe2',
      stats: [{ statId: CAST, min: [21], max: [] }],
      bases: [BASE],
    })
    expect(marked()).toHaveLength(1)
    expect(marked()[0].textContent).toContain('increased Cast Speed')
    expect(title()).toBe('T4 of 8, 100% roll. You searched for T3')
  })

  it('marks a line of two mods of which neither is good enough', async () => {
    const { show, title } = setup({ [BASE]: { [MANA]: ladder(55, 7, [55, 64], [35, 54]) } })
    await show(ctx(55, 'poe2', MANA))
    expect(title()).toBeUndefined() // [21-24] is in no list
    const both = setup({
      [BASE]: {
        [MANA]: {
          limit: 55,
          isLowBest: false,
          ladders: [...ladder(55, 7, [55, 64], [35, 54]).ladders, { wanted: null, rolls: [{ min: 21, max: 24 }] }],
        },
      },
    })
    await both.show(ctx(55, 'poe2', MANA))
    expect(both.title()).toBe('Can roll worse than the T7 you searched for')
  })

  it('asks once per base and search', async () => {
    const { ask, show, marked } = setup(castT3)
    await show()
    await show()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(marked()).toHaveLength(1)
    await show(ctx(19))
    expect(ask).toHaveBeenCalledTimes(2)
    await show(ctx(19, 'poe1'))
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('sends the min that was there before it was raised', async () => {
    const { ask, show } = setup(castT3)
    await show()
    await show(ctx(23))
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ stats: [{ statId: CAST, min: [23, 21], max: [] }] }))
  })

  it('asks nothing for a search without numbers, and takes old marks away', async () => {
    const { ask, show, marked } = setup(castT3)
    await show()
    await show({ ...ctx(21), searchQuery: null })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(marked()).toHaveLength(0)
  })

  it('asks again after a failure', async () => {
    const { ask, show, marked } = setup(castT3)
    ask.mockRejectedValue(new Error('no background'))
    await show()
    ask.mockResolvedValue(null)
    await show()
    expect(marked()).toHaveLength(0)
    ask.mockResolvedValue(castT3)
    await show()
    expect(marked()).toHaveLength(1)
  })

  it('ignores a reply for an earlier search or a row that was cleaned up', async () => {
    const { ask, e, row, show, marked } = setup(castT3)
    let answer: (r: SearchedTiers) => void = () => {}
    ask.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await show()
    ask.mockResolvedValueOnce({})
    await show(ctx(19))
    answer(castT3)
    await tick()
    expect(marked()).toHaveLength(0)

    ask.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await show()
    e.cleanup?.(row)
    answer(castT3)
    await tick()
    expect(marked()).toHaveLength(0)
  })

  it('leaves nothing behind', async () => {
    const { e, row, show } = setup(castT3)
    const before = row.outerHTML
    await show()
    expect(row.outerHTML).not.toBe(before)
    e.cleanup?.(row)
    expect(row.outerHTML).toBe(before)
  })
})
