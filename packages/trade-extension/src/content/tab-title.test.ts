// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startTabTitle, type TabTitle, type TabTitleDeps } from './tab-title'

const SITE = 'Trade - Path of Exile'
const SEARCH = 'https://www.pathofexile.com/trade/search/Standard'

let tab: TabTitle | null = null

/** Lets the title observers run. */
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}
const write = async (title: string) => {
  document.title = title
  await settle()
}

function setup(over: Partial<TabTitleDeps> = {}) {
  const state = {
    url: `${SEARCH}/aaa`,
    on: true,
    saved: null as string | null,
    read: 'Ring' as string | null,
  }
  tab = startTabTitle({
    doc: document,
    on: () => state.on,
    getUrl: () => state.url,
    saved: () => state.saved,
    read: () => state.read,
    ...over,
  })
  const go = (url: string) => {
    state.url = url
    tab?.routeChanged()
  }
  return { state, go, tab }
}

beforeEach(() => {
  vi.useFakeTimers()
  document.head.innerHTML = `<title>${SITE}</title>`
})

afterEach(() => {
  tab?.stop()
  tab = null
  vi.useRealTimers()
})

describe('startTabTitle', () => {
  it('names the tab after a search', () => {
    const { tab } = setup()
    expect(document.title).toBe(SITE)
    tab.onSearch(null)
    expect(document.title).toBe('Ring')
  })

  it('normalizes the whitespace of a name', async () => {
    const { tab, state } = setup()
    state.read = '  Ring \n  (Rare) '
    tab.onSearch(null)
    await settle()
    expect(document.title).toBe('Ring (Rare)')
  })

  it('prefers the saved name, and follows it on refresh', () => {
    const { tab, state } = setup()
    state.saved = 'My rings'
    tab.onSearch(null)
    expect(document.title).toBe('My rings')
    state.saved = 'Better rings'
    tab.refresh()
    expect(document.title).toBe('Better rings')
    state.saved = null
    tab.refresh()
    expect(document.title).toBe('Ring')
  })

  it('marks a live search, and keeps the name when only live changes', () => {
    const { tab, state, go } = setup()
    tab.onSearch(null)
    vi.advanceTimersByTime(60_000)
    state.read = 'Amulet'
    go(`${SEARCH}/aaa/live`)
    expect(document.title).toBe('⚡ Ring')
    go(`${SEARCH}/aaa`)
    expect(document.title).toBe('Ring')
  })

  it("keeps the site's count, and drops it when the site does", async () => {
    const { tab } = setup()
    tab.onSearch(null)
    await write(`(3) ${SITE}`)
    expect(document.title).toBe('(3) Ring')
    await write(SITE)
    expect(document.title).toBe('Ring')
    tab.stop()
    expect(document.title).toBe(SITE)
  })

  it("corrects the site's write on focus", async () => {
    const { tab } = setup()
    tab.onSearch(null)
    await write(SITE)
    expect(document.title).toBe('Ring')
  })

  it("does not take its own name for the site's title", async () => {
    const { tab, state } = setup()
    tab.onSearch(null)
    await write('(2) ⚡ Ring')
    expect(document.title).toBe('(2) Ring')
    state.on = false
    tab.refresh()
    expect(document.title).toBe(`(2) ${SITE}`)
  })

  it('restores the title when switched off, and renames when on again', () => {
    const { tab, state } = setup()
    tab.onSearch(null)
    state.on = false
    tab.refresh()
    expect(document.title).toBe(SITE)
    state.on = true
    tab.refresh()
    expect(document.title).toBe('Ring')
  })

  it('leaves the title alone while there is no name', async () => {
    const { tab, state } = setup()
    state.read = null
    tab.onSearch(null)
    await write('Something else')
    tab.refresh()
    expect(document.title).toBe('Something else')
  })

  it('keeps the name when the address follows a search, then finds the next one by delayed reads', () => {
    const { tab, state, go } = setup()
    tab.onSearch(null)
    state.read = null
    vi.advanceTimersByTime(100)
    go(`${SEARCH}/bbb`)
    expect(document.title).toBe('Ring')

    vi.advanceTimersByTime(5000)
    go(`${SEARCH}/ccc`)
    expect(document.title).toBe(SITE)
    vi.advanceTimersByTime(500)
    expect(document.title).toBe(SITE)
    state.read = 'Amulet'
    vi.advanceTimersByTime(1000)
    expect(document.title).toBe('Amulet')
    state.read = 'Belt'
    vi.advanceTimersByTime(10_000)
    expect(document.title).toBe('Amulet')
  })

  it('reads with the query of the search that ran', () => {
    const read = vi.fn((_loc: unknown, _query: unknown) => 'Ring')
    const { tab } = setup({ read })
    const query = { stats: [] }
    tab.onSearch(query)
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.anything(), query)
  })

  it.each([
    ['no search', SEARCH],
    ['bulk exchange', 'https://www.pathofexile.com/trade/exchange/Standard'],
  ])('drops the name right after a search when the address goes to %s', (_, url) => {
    const { tab, go } = setup()
    tab.onSearch(null)
    go(url)
    expect(document.title).toBe(SITE)
  })

  it('a search explains one address change, not the next', () => {
    const { tab, state, go } = setup()
    tab.onSearch(null)
    go(`${SEARCH}/bbb`)
    expect(document.title).toBe('Ring')
    state.read = 'Amulet'
    go(`${SEARCH}/ccc`)
    expect(document.title).toBe(SITE)
    vi.advanceTimersByTime(500)
    expect(document.title).toBe('Amulet')
  })

  it('reads at 500, 1500 and 4000 ms after start', () => {
    const read = vi.fn(() => null)
    setup({ read })
    vi.advanceTimersByTime(499)
    expect(read).toHaveBeenCalledTimes(0)
    vi.advanceTimersByTime(1)
    expect(read).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(read).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(2500)
    expect(read).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(60_000)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('does not read for an address without a search', () => {
    const read = vi.fn(() => 'Ring')
    const { go } = setup({ read, getUrl: () => SEARCH })
    go(SEARCH)
    vi.advanceTimersByTime(10_000)
    expect(read).not.toHaveBeenCalled()
    expect(document.title).toBe(SITE)
  })

  it('does not rename when filters change without a search', async () => {
    const { tab, state } = setup()
    tab.onSearch(null)
    state.read = 'Amulet'
    vi.advanceTimersByTime(60_000)
    tab.refresh()
    await write(SITE)
    expect(document.title).toBe('Ring')
  })

  it('restores the title off the trade pages', () => {
    const { tab, go } = setup()
    tab.onSearch(null)
    vi.advanceTimersByTime(60_000)
    go('https://www.pathofexile.com/forum')
    expect(document.title).toBe(SITE)
  })

  it('notices a replaced title element', async () => {
    const { tab } = setup()
    tab.onSearch(null)
    await settle()
    const title = document.createElement('title')
    title.textContent = `(1) ${SITE}`
    document.head.querySelector('title')?.replaceWith(title)
    await settle()
    expect(document.title).toBe('(1) Ring')
  })

  it('gives up a fight with another writer, until the next search', async () => {
    let writes = 0
    const other = new MutationObserver(() => {
      if (document.title === 'Other') return
      // A cap, so a failing guard ends the test instead of freezing it.
      if (++writes < 100) document.title = 'Other'
    })
    const { tab } = setup()
    other.observe(document.head, { childList: true, subtree: true, characterData: true })
    tab.onSearch(null)
    await settle()
    expect(writes).toBe(5)
    expect(document.title).toBe('Other')
    tab.onSearch(null)
    await settle()
    expect(writes).toBe(10)
    other.disconnect()
    tab.refresh()
    expect(document.title).toBe('Ring')
  })

  it('counts again after 10 seconds', async () => {
    const { tab } = setup()
    tab.onSearch(null)
    for (let i = 0; i < 12; i++) {
      await write('Other')
      expect(document.title).toBe('Ring')
      vi.advanceTimersByTime(3000)
    }
  })

  it('never takes a rising live count for a fight', async () => {
    const { tab } = setup()
    tab.onSearch(null)
    for (let i = 1; i <= 20; i++) {
      await write(`(${i}) ${SITE}`)
      expect(document.title).toBe(`(${i}) Ring`)
    }
  })

  it('treats a throwing dep as nothing', () => {
    const boom = () => {
      throw new Error('boom')
    }
    const { tab } = setup({ saved: boom })
    tab.onSearch(null)
    expect(document.title).toBe('Ring')
    tab.stop()
    const broken = setup({ on: boom, getUrl: boom, read: boom })
    expect(() => broken.tab.onSearch(null)).not.toThrow()
    expect(document.title).toBe(SITE)
  })

  it('restores on stop and writes nothing afterwards', async () => {
    const { tab, state, go } = setup()
    tab.onSearch(null)
    vi.advanceTimersByTime(60_000)
    go(`${SEARCH}/bbb`)
    tab.onSearch(null)
    tab.stop()
    expect(document.title).toBe(SITE)
    state.saved = 'My rings'
    tab.onSearch(null)
    tab.refresh()
    go(`${SEARCH}/ccc`)
    vi.advanceTimersByTime(10_000)
    await write('Something else')
    expect(document.title).toBe('Something else')
  })
})
