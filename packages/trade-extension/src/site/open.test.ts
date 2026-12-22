// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import bundled from '../../data/selectors.json'
import { buildQueryUrl, parseTradeLocation } from './location'
import { type NavWindow, OPEN_PENDING_KEY, OPEN_PENDING_TTL_MS, openTrade, recoverDeadSlug, tradeUrlFor } from './open'
import type { SelectorTable } from './selectors'
import { encodeQuerySlug } from './slug'

const sel = (bundled as SelectorTable).games
const QUERY = { status: { option: 'online' }, stats: [{ type: 'and', filters: [] }] }
const NOW = 1_700_000_000_000

const fixture = (dir: string, file: string) =>
  new DOMParser().parseFromString(
    readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures', dir, file), 'utf8'),
    'text/html',
  )

function fakeWin(href: string, doc: Document = document): NavWindow & { assign: ReturnType<typeof vi.fn> } {
  const assign = vi.fn()
  const replace = vi.fn()
  return {
    location: { href, origin: new URL(href).origin, assign, replace },
    sessionStorage: window.sessionStorage,
    document: doc,
    assign,
  }
}

const stored = () => JSON.parse(window.sessionStorage.getItem(OPEN_PENDING_KEY) ?? 'null')

beforeEach(() => {
  window.sessionStorage.clear()
})

describe('tradeUrlFor', () => {
  it('keeps the poe2 realm on a page whose address has none yet', () => {
    const at = parseTradeLocation('https://pathofexile2.com/trade/search')
    const trade = { game: 'poe2', type: 'search', slug: 'H4sIabc', query: null, league: null } as const
    expect(tradeUrlFor(at, trade, 'Standard')).toBe('https://pathofexile2.com/trade/search/poe2/Standard/H4sIabc')
  })
})

describe('openTrade', () => {
  it('navigates to the slug URL in the given league', async () => {
    const win = fakeWin('https://www.pathofexile.com/trade/search/Standard/abc')
    await openTrade(win, { game: 'poe1', type: 'search', slug: 'Xyz12', query: null, league: 'Hardcore' }, 'Standard')
    expect(win.location.assign).toHaveBeenCalledWith('https://www.pathofexile.com/trade/search/Hardcore/Xyz12')
  })

  it('uses currentLeague when the trade has no league', async () => {
    const win = fakeWin('https://www.pathofexile.com/trade/search/Standard')
    await openTrade(win, { game: 'poe1', type: 'search', slug: 'Xyz12', query: null, league: null }, 'Keepers')
    expect(win.location.assign).toHaveBeenCalledWith('https://www.pathofexile.com/trade/search/Keepers/Xyz12')
  })

  it('records {slug, query, at} in session storage before navigating', async () => {
    const win = fakeWin('https://www.pathofexile.com/trade/search/Standard')
    win.assign.mockImplementation(() => {
      expect(stored()).toEqual({ slug: 'Xyz12', query: QUERY, at: NOW })
    })
    await openTrade(win, { game: 'poe1', type: 'search', slug: 'Xyz12', query: QUERY, league: null }, 'Standard', {
      now: () => NOW,
    })
    expect(win.location.assign).toHaveBeenCalledOnce()
  })

  it('opens the live view of a search', async () => {
    const win = fakeWin('https://pathofexile2.com/trade/search/poe2/Standard')
    await openTrade(win, { game: 'poe2', type: 'search', slug: 'Q1', query: null, league: null }, 'Standard', {
      live: true,
    })
    expect(win.location.assign).toHaveBeenCalledWith('https://pathofexile2.com/trade/search/poe2/Standard/Q1/live')
  })

  it('keeps the current site for the same game (legacy /trade2) and uses the default site for the other game', () => {
    const legacy = parseTradeLocation('https://www.pathofexile.com/trade2/search/poe2/Standard')
    const t = { game: 'poe2' as const, type: 'search' as const, slug: 'Q1', query: null, league: null }
    expect(tradeUrlFor(legacy, t, 'Standard')).toBe('https://www.pathofexile.com/trade2/search/poe2/Standard/Q1')
    const poe1 = parseTradeLocation('https://www.pathofexile.com/trade/search/Standard')
    expect(tradeUrlFor(poe1, t, 'Dawn')).toBe('https://pathofexile2.com/trade/search/poe2/Dawn/Q1')
    expect(tradeUrlFor(null, { ...t, game: 'poe1' }, 'Standard')).toBe(
      'https://www.pathofexile.com/trade/search/Standard/Q1',
    )
  })

  it('goes straight to the query URL for a legacy slug on another site (session storage would not carry over)', async () => {
    const win = fakeWin('https://www.pathofexile.com/trade/search/Standard')
    await openTrade(win, { game: 'poe2', type: 'search', slug: 'Old1', query: QUERY, league: null }, 'Dawn')
    const loc = parseTradeLocation('https://pathofexile2.com/trade/search/poe2/Dawn')!
    expect(win.location.assign).toHaveBeenCalledWith(await buildQueryUrl(loc, QUERY))
    expect(stored()).toBeNull()
  })
})

describe('recoverDeadSlug', () => {
  const deadUrl = 'https://www.pathofexile.com/trade/search/Standard/Old1'
  const pending = (over: Partial<{ slug: string; query: unknown; at: number }> = {}) =>
    window.sessionStorage.setItem(OPEN_PENDING_KEY, JSON.stringify({ slug: 'Old1', query: QUERY, at: NOW, ...over }))

  it('unknown-search page + stored query: replaces the URL with the query slug URL', async () => {
    pending()
    const win = fakeWin(deadUrl, fixture('poe1', 'unknown-search.html'))
    expect(await recoverDeadSlug(win, sel.poe1, { now: () => NOW + 2000, timeoutMs: 50 })).toBe('redirected')
    const loc = parseTradeLocation(deadUrl)!
    const target = await buildQueryUrl(loc, QUERY)
    expect(target).toContain(await encodeQuerySlug(QUERY))
    expect(target).not.toContain('?q=')
    expect(win.location.replace).toHaveBeenCalledWith(target)
    expect(stored()).toBeNull()
  })

  it('unknown-search page + query null: leaves the page alone', async () => {
    pending({ query: null })
    const win = fakeWin(deadUrl, fixture('poe1', 'unknown-search.html'))
    expect(await recoverDeadSlug(win, sel.poe1, { now: () => NOW, timeoutMs: 50 })).toBe('none')
    expect(win.location.replace).not.toHaveBeenCalled()
    expect(win.location.assign).not.toHaveBeenCalled()
  })

  it('no stored record: leaves the page alone', async () => {
    const win = fakeWin(deadUrl, fixture('poe1', 'unknown-search.html'))
    expect(await recoverDeadSlug(win, sel.poe1, { now: () => NOW, timeoutMs: 50 })).toBe('none')
    expect(win.location.replace).not.toHaveBeenCalled()
  })

  it('works on the PoE2 sites too, keeping the realm and live suffix', async () => {
    pending()
    const url = 'https://pathofexile2.com/trade/search/poe2/Dawn/Old1/live'
    const win = fakeWin(url, fixture('poe2', 'unknown-search.html'))
    expect(await recoverDeadSlug(win, sel.poe2, { now: () => NOW, timeoutMs: 50 })).toBe('redirected')
    const target = `${await buildQueryUrl(parseTradeLocation(url)!, QUERY)}/live`
    expect(win.location.replace).toHaveBeenCalledWith(target)
  })

  it('a live results page is left alone, and the record is consumed', async () => {
    pending()
    const win = fakeWin(deadUrl, fixture('poe1', 'results.html'))
    expect(await recoverDeadSlug(win, sel.poe1, { now: () => NOW, timeoutMs: 30 })).toBe('none')
    expect(win.location.replace).not.toHaveBeenCalled()
    expect(stored()).toBeNull()
  })

  it('waits for the error state to render', async () => {
    pending()
    const doc = fixture('poe1', 'unknown-search.html')
    const toast = doc.querySelector(sel.poe1.unknownSearch)!
    const parent = toast.parentElement!
    toast.remove()
    const win = fakeWin(deadUrl, doc)
    const p = recoverDeadSlug(win, sel.poe1, { now: () => NOW, timeoutMs: 1000 })
    setTimeout(() => parent.appendChild(toast), 10)
    expect(await p).toBe('redirected')
  })

  it('ignores a record for another slug, a stale record and gzip slugs', async () => {
    const doc = fixture('poe1', 'unknown-search.html')
    pending({ slug: 'Other' })
    expect(await recoverDeadSlug(fakeWin(deadUrl, doc), sel.poe1, { now: () => NOW, timeoutMs: 20 })).toBe('none')
    pending({ at: NOW - OPEN_PENDING_TTL_MS - 1 })
    expect(await recoverDeadSlug(fakeWin(deadUrl, doc), sel.poe1, { now: () => NOW, timeoutMs: 20 })).toBe('none')
    const gz = await encodeQuerySlug(QUERY)
    pending({ slug: gz })
    const gzWin = fakeWin(`https://www.pathofexile.com/trade/search/Standard/${gz}`, doc)
    expect(await recoverDeadSlug(gzWin, sel.poe1, { now: () => NOW, timeoutMs: 20 })).toBe('none')
    expect(gzWin.location.replace).not.toHaveBeenCalled()
  })

  it('a dead slug opened any other way asks findQuery for a query', async () => {
    const win = fakeWin(deadUrl, fixture('poe1', 'unknown-search.html'))
    const findQuery = vi.fn(async () => QUERY)
    expect(await recoverDeadSlug(win, sel.poe1, { timeoutMs: 50, findQuery })).toBe('redirected')
    expect(findQuery).toHaveBeenCalledWith(expect.objectContaining({ slug: 'Old1', game: 'poe1' }))
    expect(win.location.replace).toHaveBeenCalledWith(await buildQueryUrl(parseTradeLocation(deadUrl)!, QUERY))
  })

  it('findQuery is not asked while the slug still works, for query slugs, or when a query was recorded', async () => {
    const findQuery = vi.fn(async () => ({ guess: true }))
    const live = fakeWin(deadUrl, fixture('poe1', 'results.html'))
    expect(await recoverDeadSlug(live, sel.poe1, { timeoutMs: 20, findQuery })).toBe('none')
    const doc = fixture('poe1', 'unknown-search.html')
    const gz = fakeWin(`https://www.pathofexile.com/trade/search/Standard/${await encodeQuerySlug(QUERY)}`, doc)
    expect(await recoverDeadSlug(gz, sel.poe1, { timeoutMs: 20, findQuery })).toBe('none')
    pending()
    expect(await recoverDeadSlug(fakeWin(deadUrl, doc), sel.poe1, { now: () => NOW, timeoutMs: 20, findQuery })).toBe(
      'redirected',
    )
    expect(findQuery).not.toHaveBeenCalled()
  })

  it('leaves the page alone when findQuery has nothing, or the user already moved on', async () => {
    const doc = fixture('poe1', 'unknown-search.html')
    const none = fakeWin(deadUrl, doc)
    expect(await recoverDeadSlug(none, sel.poe1, { timeoutMs: 20, findQuery: async () => null })).toBe('none')
    const moved = fakeWin(deadUrl, doc)
    const findQuery = async () => {
      moved.location.href = 'https://www.pathofexile.com/trade/search/Standard/New1'
      return QUERY
    }
    expect(await recoverDeadSlug(moved, sel.poe1, { timeoutMs: 20, findQuery })).toBe('none')
    expect(moved.location.replace).not.toHaveBeenCalled()
  })

  it('survives a corrupt record', async () => {
    window.sessionStorage.setItem(OPEN_PENDING_KEY, '{nope')
    const win = fakeWin(deadUrl, fixture('poe1', 'unknown-search.html'))
    expect(await recoverDeadSlug(win, sel.poe1, { now: () => NOW, timeoutMs: 20 })).toBe('none')
  })
})
