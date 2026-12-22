import type { Listing } from '../listings/types'
import type { Game } from '../site/location'
import type { ChangeHub, KeyValueStore } from '../storage/kv'
import { createPersistedStore, type PersistedBase } from '../storage/persist'
import { KEYS, normalizePins } from '../storage/schema'

export interface PinnedItem {
  listingId: string
  game: Game
  listing: Listing
  pinnedAt: string
  /** The search the listing was found in (its URL slug), for the Pinned page's link. */
  searchSlug?: string | null
  league?: string | null
}

/** Oldest pins are dropped beyond this. */
export const PINS_CAP = 200

export interface PinsState extends PersistedBase {
  pins: PinnedItem[]
  pin(item: PinnedItem): void
  unpin(listingId: string): void
  clear(): void
}

export function createPinsStore({ kv, hub }: { kv: KeyValueStore; hub: ChangeHub }) {
  return createPersistedStore<PinsState, PinnedItem[]>({
    kv,
    hub,
    key: KEYS.pins,
    normalize: normalizePins,
    select: (s) => s.pins,
    apply: (pins) => ({ pins }),
    build: (set) => ({
      pins: [],
      pin: (item) =>
        set((s) =>
          s.pins.some((p) => p.listingId === item.listingId) ? s : { pins: [...s.pins, item].slice(-PINS_CAP) },
        ),
      unpin: (listingId) => set((s) => ({ pins: s.pins.filter((p) => p.listingId !== listingId) })),
      clear: () => set({ pins: [] }),
    }),
  })
}
