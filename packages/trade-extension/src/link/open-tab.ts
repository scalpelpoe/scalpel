import { PAGE_MATCHES } from '../config'
import { parseTradeLocation } from '../site/location'

export interface TabLike {
  id?: number
  url?: string
  windowId: number
  lastAccessed?: number
}
export interface TabsLike {
  query(q: { url: string[] }): Promise<TabLike[]>
  update(id: number, p: { url: string; active: true }): Promise<unknown>
  create(p: { url: string }): Promise<unknown>
}

/** False when the URL is not a trade page or the browser refused. */
export async function openInTradeTab(
  url: string,
  tabs: TabsLike,
  focusWindow: (windowId: number) => Promise<unknown>,
): Promise<boolean> {
  const target = parseTradeLocation(url)
  if (!target) return false
  try {
    const open = await tabs.query({ url: PAGE_MATCHES })
    // A tab on the site's home or other non-search page doesn't count: it isn't ours to take over.
    let best: TabLike | null = null
    for (const t of open) {
      if (t.id === undefined || t.url === undefined) continue
      const at = parseTradeLocation(t.url)
      // Navigating a live search away would end it.
      if (at?.game !== target.game || at.live) continue
      if (best === null || (t.lastAccessed ?? 0) > (best.lastAccessed ?? 0)) best = t
    }
    if (best?.id !== undefined) {
      let updated = false
      try {
        await tabs.update(best.id, { url, active: true })
        updated = true
      } catch {
        // The tab closed meanwhile: fall through to a new one.
      }
      if (updated) {
        // The page is already open; failing to raise its window doesn't undo that.
        try {
          await focusWindow(best.windowId)
        } catch {}
        return true
      }
    }
    await tabs.create({ url })
    return true
  } catch {
    return false
  }
}
