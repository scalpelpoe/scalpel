import type { Listing } from './types'

export const MAX_LISTINGS = 2000

export class ListingStore {
  private byId = new Map<string, Listing>()
  private listeners = new Set<(ids: string[]) => void>()

  put(listings: Listing[]): void {
    if (listings.length === 0) return
    for (const l of listings) {
      this.byId.delete(l.id)
      this.byId.set(l.id, l)
    }
    while (this.byId.size > MAX_LISTINGS) {
      const oldest = this.byId.keys().next()
      if (oldest.done) break
      this.byId.delete(oldest.value)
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

  onPut(cb: (ids: string[]) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  /** Drop every listing whose id is not in `ids`. */
  retainOnly(ids: Iterable<string>): void {
    const keep = new Set(ids)
    for (const id of [...this.byId.keys()]) if (!keep.has(id)) this.byId.delete(id)
  }

  clear(): void {
    this.byId.clear()
  }
}
