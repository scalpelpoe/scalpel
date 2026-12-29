import type { Listing } from './types'

export const MAX_LISTINGS = 2000

export class ListingStore {
  private byId = new Map<string, Listing>()
  /** Items as the site sent them, for listings it has no copy text for (PoE2). */
  private items = new Map<string, object>()
  private listeners = new Set<(ids: string[]) => void>()

  put(listings: Listing[], items: ReadonlyMap<string, object> = new Map()): void {
    if (listings.length === 0) return
    for (const l of listings) {
      this.byId.delete(l.id)
      this.byId.set(l.id, l)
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

  /** Drop every listing whose id is not in `ids`. */
  retainOnly(ids: Iterable<string>): void {
    const keep = new Set(ids)
    for (const id of [...this.byId.keys()]) if (!keep.has(id)) this.drop(id)
  }

  clear(): void {
    this.byId.clear()
    this.items.clear()
  }

  private drop(id: string): void {
    this.byId.delete(id)
    this.items.delete(id)
  }
}
