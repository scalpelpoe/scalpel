// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchLookup } from '../tap/lookup'
import { explainFailedSearch, failedSearchReason } from './failed-search'

const sel = { unknownSearch: '.toast-container .toast.toast-error', resultRow: '.row[data-id]' }
const PAGE = 'https://pathofexile2.com/trade/search/poe2/Standard/H4sIabc'
const TOAST =
  '<div class="toast-container"><div class="toast toast-error"><div class="toast-message">The search is no longer valid.</div></div></div>'
const failed = (over: Partial<SearchLookup> = {}): SearchLookup => ({
  status: 429,
  retryAfter: null,
  message: '',
  ...over,
})
const note = () => document.querySelector('.st-failed-search')?.textContent ?? null
const explain = (l: SearchLookup | null | undefined, url = PAGE) =>
  explainFailedSearch(window, sel, url, async () => l, 30)

const retry = () => document.querySelector<HTMLAnchorElement>('.st-failed-search a')

afterEach(() => void vi.useRealTimers())

beforeEach(() => {
  document.body.innerHTML = TOAST
})

describe('failedSearchReason', () => {
  it('names each cause with the site answer', () => {
    expect(failedSearchReason(failed({ retryAfter: 60, message: 'Rate limit exceeded' }))).toBe(
      'Your search is fine. You sent too many requests, so wait 60 seconds. (429: Rate limit exceeded)',
    )
    expect(failedSearchReason(failed())).toContain('wait a few minutes. (429)')
    expect(failedSearchReason(failed({ status: 401 }))).toContain('signed out')
    expect(failedSearchReason(failed({ status: 400, message: 'Invalid query' }))).toBe(
      'The trade site refused this search. (400: Invalid query)',
    )
    expect(failedSearchReason(failed({ status: 0 }))).toContain("didn't answer")
    expect(failedSearchReason(null)).toContain("didn't look this search up")
    expect(failedSearchReason(failed({ status: 200 }))).toBeNull()
  })
})

describe('explainFailedSearch', () => {
  it('adds the reason under the site error, as text', async () => {
    await explain(failed({ status: 400, message: '<b>x</b>' }))
    expect(note()).toBe('Scalpel Trade: The trade site refused this search. (400: <b>x</b>)')
    expect(document.querySelector('.st-failed-search b')).toBeNull()
  })

  it('counts the wait down, then links back to the search that failed', async () => {
    vi.useFakeTimers()
    await explain(failed({ retryAfter: 180 }))
    expect(note()).toContain('wait 3 minutes. (429)')
    expect(retry()).toBeNull()
    vi.advanceTimersByTime(150_000)
    expect(note()).toContain('wait 30 seconds. (429)')
    expect(retry()).toBeNull()
    vi.advanceTimersByTime(30_000)
    expect(note()).toContain('the wait is over')
    expect(retry()?.href).toBe(PAGE)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops counting when the message is closed', async () => {
    vi.useFakeTimers()
    await explain(failed({ retryAfter: 60 }))
    document.body.innerHTML = ''
    vi.advanceTimersByTime(1000)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('links back at once when no wait is given, without closing the message', async () => {
    await explain(failed())
    const closed = vi.fn()
    document.querySelector('.toast')!.addEventListener('click', closed)
    const link = retry()!
    link.addEventListener('click', (e) => e.preventDefault())
    link.click()
    expect(closed).not.toHaveBeenCalled()
  })

  it('offers no retry for a search the site refused', async () => {
    await explain(failed({ status: 400 }))
    expect(note()).toContain('refused')
    expect(retry()).toBeNull()
  })

  it('waits for the site error', async () => {
    document.body.innerHTML = ''
    const done = explainFailedSearch(window, sel, PAGE, async () => failed(), 1000)
    document.body.innerHTML = TOAST
    await done
    expect(note()).toContain('429')
  })

  it('says nothing without a search in the address, with results shown, or when the lookup worked', async () => {
    await explain(failed(), 'https://pathofexile2.com/trade/search/poe2/Standard')
    await explain(failed({ status: 200 }))
    await explain(undefined)
    document.body.innerHTML = `${TOAST}<div class="row" data-id="a"></div>`
    await explain(failed())
    expect(note()).toBeNull()
  })

  it('a lookup that was never sent only means something on the PoE2 site', async () => {
    await explain(null, 'https://www.pathofexile.com/trade/search/Standard/H4sIabc')
    expect(note()).toBeNull()
    await explain(null)
    expect(note()).toContain("didn't look this search up")
  })
})
