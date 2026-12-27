import { sameSearch, type TradeLocation } from '../site/location'
import type { ChangeHub, KeyValueStore } from '../storage/kv'
import { createPersistedStore, type PersistedBase } from '../storage/persist'
import { KEYS, normalizeHistory } from '../storage/schema'

export interface HistoryEntry {
  id: string
  title: string
  /** The mods it asked for, by name. Absent when it had none, and on older entries. */
  mods?: string[]
  location: TradeLocation
  query: unknown | null
  createdAt: string
}

/** Better Trading's maximumHistoryLength. */
export const HISTORY_CAP = 50

export interface HistoryState extends PersistedBase {
  entries: HistoryEntry[]
  /** Newest first. Skips an entry that is the same search as the newest one. */
  log(entry: HistoryEntry): void
  clear(): void
}

export function createHistoryStore({ kv, hub }: { kv: KeyValueStore; hub: ChangeHub }) {
  return createPersistedStore<HistoryState, HistoryEntry[]>({
    kv,
    hub,
    key: KEYS.history,
    normalize: normalizeHistory,
    select: (s) => s.entries,
    apply: (entries) => ({ entries }),
    build: (set) => ({
      entries: [],
      log: (entry) =>
        set((s) => {
          const newest = s.entries[0]
          if (newest && sameSearch(newest.location, entry.location)) return s
          return { entries: [entry, ...s.entries].slice(0, HISTORY_CAP) }
        }),
      clear: () => set({ entries: [] }),
    }),
  })
}
