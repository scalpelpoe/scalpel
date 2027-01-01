import type { Listing } from './types'

export const MAX_LISTINGS = 2000

export class ListingStore {
  private byId = new Map<string, Listing>()
  /** Items as the site sent them, for listings it has no copy text for (PoE2). */
  private items = new Map<string, object>()
  private listeners = new Set<(ids: string[]) => void>()
  /** Its own order: `byId` is reordered on each put for eviction. */
  private loadedIds = new Set<string>()
  private snapshot: readonly Listing[] | null = null
  private changeListeners = new Set<() => void>()

  put(listings: Listing[], items: ReadonlyMap<string, object> = new Map()): void {
    if (listings.length === 0) return
    for (const l of listings) {
      this.byId.delete(l.id)
      this.byId.set(l.id, l)
      this.loadedIds.add(l.id)
      const item = items.get(l.id)
      if (item) this.items.set(l.id, item)
    }
    while (this.byId.size > MAX_LISTINGS) {
      const oldest = this.byId.keys().next()
      if (oldest.done) break
      this.drop(oldest.value)
    }
    const ids = listings.map((l) => l.id)
    for (const cb of [...this.listeners]) {
      try {
        cb(ids)
      } catch {
        // one bad subscriber must not starve the others
      }
    }
    this.changed()
  }

  get(id: string): Listing | undefined {
    return this.byId.get(id)
  }

  item(id: string): object | undefined {
    return this.items.get(id)
  }

  onPut(cb: (ids: string[]) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  /** Listings put since the last `retainOnly` or `clear`, in first-put order. */
  loaded(): readonly Listing[] {
    this.snapshot ??= [...this.loadedIds].flatMap((id) => this.byId.get(id) ?? [])
    return this.snapshot
  }

  /** Takes the listings that `shown` says no to out of `loaded()`. `get` still has them. */
  unload(shown: (id: string) => boolean): void {
    const gone = [...this.loadedIds].filter((id) => !shown(id))
    if (gone.length === 0) return
    for (const id of gone) this.loadedIds.delete(id)
    this.changed()
  }

  onChange(cb: () => void): () => void {
    this.changeListeners.add(cb)
    return () => {
      this.changeListeners.delete(cb)
    }
  }

  /** Drop every listing whose id is not in `ids`. */
  retainOnly(ids: Iterable<string>): void {
    const keep = new Set(ids)
    for (const id of [...this.byId.keys()]) if (!keep.has(id)) this.drop(id)
    // A new search: what it keeps may have no row on the page.
    this.loadedIds.clear()
    this.changed()
  }

  clear(): void {
    this.byId.clear()
    this.items.clear()
    this.loadedIds.clear()
    this.changed()
  }

  private changed(): void {
    this.snapshot = null
    for (const cb of [...this.changeListeners]) {
      try {
        cb()
      } catch {
        // one bad subscriber must not starve the others
      }
    }
  }

  private drop(id: string): void {
    this.byId.delete(id)
    this.items.delete(id)
    this.loadedIds.delete(id)
  }
}
