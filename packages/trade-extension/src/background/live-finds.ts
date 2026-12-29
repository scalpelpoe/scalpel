import { parseLiveBatch } from '@shared/trade-link/protocol'
import { LIVE_FINDS_CAP, type LiveFind, type LiveFoundMessage, type ShowListingMessage } from '../live-finds/types'
import { buildTradeUrl, parseTradeLocation, sameSearch } from '../site/location'
import type { KeyValueStore } from '../storage/kv'
import { KEYS, normalizeLiveFinds } from '../storage/schema'

/** The parts of `chrome.tabs` this uses. */
export interface FindTabs {
  get(id: number): Promise<{ url?: string; status?: string }>
  update(id: number, p: { active: true }): Promise<{ windowId: number } | undefined>
  create(p: { url: string }): Promise<{ id?: number }>
  sendMessage(id: number, m: ShowListingMessage): Promise<unknown>
}

export interface LiveFinds {
  add(m: LiveFoundMessage, tabId: number): Promise<void>
  /** One find, or all of them (null). */
  drop(id: string | null): Promise<void>
  /** Goes to the listing in the tab that found it. When that tab is gone, opens the search in a new one. */
  show(id: string): Promise<void>
}

/** The listings that the live searches of every tab found. Make only one: it takes turns with itself. */
export function createLiveFinds(deps: {
  kv: KeyValueStore
  tabs: FindTabs
  focusWindow(id: number): Promise<unknown>
  now(): number
}): LiveFinds {
  const { kv, tabs } = deps
  const read = async () => normalizeLiveFinds(await kv.get<unknown>(KEYS.liveFinds)).value

  let queue: Promise<void> = Promise.resolve()
  const change = (next: (finds: LiveFind[]) => LiveFind[]): Promise<void> => {
    queue = queue
      .then(async () => {
        const finds = await read()
        const changed = next(finds)
        // Every write goes to every open trade tab.
        if (changed.length > 0 || finds.length > 0) await kv.set(KEYS.liveFinds, changed)
      })
      .catch(() => {})
    return queue
  }

  /** Tabs opened here. Each one costs a search, so the other finds of a closed tab go to the same one. */
  const opened = new Set<number>()

  const show = async (id: string): Promise<void> => {
    const find = (await read()).find((f) => f.id === id)
    if (!find) return
    const { url, tabId } = find
    const target = parseTradeLocation(url)
    if (!target) return
    try {
      const { url: shown, status } = await tabs.get(tabId)
      const at = parseTradeLocation(shown ?? '')
      const right = at && sameSearch(at, target) && at.realm === target.realm
      // Still loading, or the site refused the search and took it out of the address. A second tab would ask again.
      const ours = opened.has(tabId) && (status === 'loading' || at?.slug === null)
      if (right || ours) {
        const tab = await tabs.update(tabId, { active: true })
        if (tab) await deps.focusWindow(tab.windowId).catch(() => {})
        // A page of an older version of the extension doesn't answer. Its tab is still the right one.
        await tabs.sendMessage(tabId, { type: 'showListing', id }).catch(() => {})
        return
      }
    } catch {
      // The tab is gone.
    }
    const next = (await tabs.create({ url }).catch(() => null))?.id
    if (next === undefined) return
    opened.add(next)
    await change((finds) => finds.map((f) => (f.tabId === tabId && f.url === url ? { ...f, tabId: next } : f)))
  }
  let showing: Promise<void> = Promise.resolve()

  return {
    async add(m, tabId) {
      const batch = parseLiveBatch(m)
      if (!batch || batch.listings.length === 0) return
      const { game, slug } = batch
      const at = parseTradeLocation(typeof m.url === 'string' ? m.url : '')
      if (at?.game !== game || at.slug !== slug) return
      const url = buildTradeUrl(at, slug)
      const foundAt = new Date(deps.now()).toISOString()
      const found = batch.listings.map(
        ({ id, name, baseType, rarity, art, corrupted, matched, price }): LiveFind => ({
          id,
          name,
          baseType,
          rarity,
          art,
          corrupted,
          matched,
          price,
          game,
          url,
          tabId,
          foundAt,
        }),
      )
      const ids = new Set(found.map((f) => f.id))
      // A listing that comes back has a new price, or matches a second search: the newest one counts.
      await change((finds) => [...found, ...finds.filter((f) => !ids.has(f.id))].slice(0, LIVE_FINDS_CAP))
    },

    drop: (id) => change((finds) => (id === null ? [] : finds.filter((f) => f.id !== id))),

    // One at a time: a second click must see the tab that the first one opened.
    show(id) {
      showing = showing.then(() => show(id)).catch(() => {})
      return showing
    },
  }
}
