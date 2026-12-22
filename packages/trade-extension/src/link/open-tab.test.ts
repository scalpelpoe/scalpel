import { describe, expect, it, vi } from 'vitest'
import { openInTradeTab, type TabLike, type TabsLike } from './open-tab'

const URL2 = 'https://www.pathofexile2.com/trade/search/Dawn/abc'
const fake = (open: TabLike[]) => {
  const tabs = {
    query: vi.fn(async () => open),
    update: vi.fn(async () => ({})),
    create: vi.fn(async () => ({})),
  } satisfies TabsLike
  return tabs
}

describe('openInTradeTab', () => {
  it('reuses the most recently used tab of the same game and focuses its window', async () => {
    const tabs = fake([
      { id: 1, url: 'https://www.pathofexile2.com/trade/search/A/x', windowId: 10, lastAccessed: 5 },
      { id: 2, url: 'https://www.pathofexile2.com/trade/search/A/y', windowId: 20, lastAccessed: 9 },
      { id: 3, url: 'https://www.pathofexile.com/trade/search/A/z', windowId: 30, lastAccessed: 99 },
      { id: 4, url: 'https://www.pathofexile2.com/home', windowId: 40, lastAccessed: 100 },
    ])
    const focus = vi.fn(async () => {})
    expect(await openInTradeTab(URL2, tabs, focus)).toBe(true)
    expect(tabs.update).toHaveBeenCalledWith(2, { url: URL2, active: true })
    expect(focus).toHaveBeenCalledWith(20)
    expect(tabs.create).not.toHaveBeenCalled()
  })

  it('leaves a tab running a live search alone', async () => {
    const live = { id: 1, url: 'https://www.pathofexile2.com/trade/search/A/x/live', windowId: 10, lastAccessed: 9 }
    const tabs = fake([live, { id: 2, url: 'https://www.pathofexile2.com/trade/search/A/y', windowId: 20 }])
    expect(await openInTradeTab(URL2, tabs, async () => {})).toBe(true)
    expect(tabs.update).toHaveBeenCalledWith(2, { url: URL2, active: true })

    const onlyLive = fake([live])
    expect(await openInTradeTab(URL2, onlyLive, async () => {})).toBe(true)
    expect(onlyLive.update).not.toHaveBeenCalled()
    expect(onlyLive.create).toHaveBeenCalledWith({ url: URL2 })
  })

  it('opens a new tab when only the other game has one', async () => {
    const tabs = fake([{ id: 3, url: 'https://www.pathofexile.com/trade/search/A/z', windowId: 30 }])
    expect(await openInTradeTab(URL2, tabs, async () => {})).toBe(true)
    expect(tabs.create).toHaveBeenCalledWith({ url: URL2 })
    expect(tabs.update).not.toHaveBeenCalled()
  })

  it('opens a new tab when the reused one closed meanwhile', async () => {
    const tabs = fake([{ id: 2, url: 'https://www.pathofexile2.com/trade/search/A/y', windowId: 20 }])
    tabs.update.mockRejectedValueOnce(new Error('No tab'))
    expect(await openInTradeTab(URL2, tabs, async () => {})).toBe(true)
    expect(tabs.create).toHaveBeenCalledWith({ url: URL2 })
  })

  it('still counts as opened when focusing the window fails', async () => {
    const tabs = fake([{ id: 2, url: 'https://www.pathofexile2.com/trade/search/A/y', windowId: 20 }])
    expect(
      await openInTradeTab(URL2, tabs, async () => {
        throw new Error('no window')
      }),
    ).toBe(true)
    expect(tabs.create).not.toHaveBeenCalled()
  })

  it('returns false when the browser refuses', async () => {
    const tabs = fake([])
    tabs.create.mockRejectedValueOnce(new Error('no'))
    expect(await openInTradeTab(URL2, tabs, async () => {})).toBe(false)
  })

  it('returns false when the tab lookup fails', async () => {
    const tabs = fake([])
    tabs.query.mockRejectedValueOnce(new Error('no'))
    expect(await openInTradeTab(URL2, tabs, async () => {})).toBe(false)
    expect(tabs.update).not.toHaveBeenCalled()
    expect(tabs.create).not.toHaveBeenCalled()
  })

  it('refuses a trade-looking URL that is not https', async () => {
    for (const url of [
      'javascript://www.pathofexile2.com/trade/search/Dawn/abc',
      'http://www.pathofexile2.com/trade/search/Dawn/abc',
    ]) {
      const tabs = fake([])
      expect(await openInTradeTab(url, tabs, async () => {})).toBe(false)
      expect(tabs.query).not.toHaveBeenCalled()
      expect(tabs.update).not.toHaveBeenCalled()
      expect(tabs.create).not.toHaveBeenCalled()
    }
  })

  it('refuses a URL that is not a trade page', async () => {
    const tabs = fake([])
    expect(await openInTradeTab('https://evil.example/trade/search/x/y', tabs, async () => {})).toBe(false)
    expect(tabs.query).not.toHaveBeenCalled()
    expect(tabs.update).not.toHaveBeenCalled()
    expect(tabs.create).not.toHaveBeenCalled()
  })
})
