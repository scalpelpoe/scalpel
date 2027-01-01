import { createStore, type StoreApi } from 'zustand/vanilla'
import type { ChangeHub, KeyValueStore } from '../storage/kv'
import type { PersistedBase } from '../storage/persist'
import { isFutureVersion, KEYS } from '../storage/schema'
import { blockKey, type HistoryHead, readBlock, readHead } from './blocks'
import type { HistoryChange, HistoryEntry, HistoryReply } from './types'

export interface HistoryState extends PersistedBase {
  /** Newest first. Empty while nobody has the history open. */
  entries: HistoryEntry[]
  /** False while older searches still load. */
  complete: boolean
  /** The browser couldn't read some of it. */
  missing: boolean
  log(entry: HistoryEntry): void
  remove(ids: string[]): void
  clear(): void
}

export type HistoryStore = StoreApi<HistoryState> & {
  /** Loads the history and follows it. Returns how to stop, which also drops it from memory. One at a time. */
  open(): () => void
}

const CLOSED = { entries: [], ready: false, complete: false, missing: false }

/** A page's side of the history. It only reads: the background makes the changes (`createHistoryLog`). */
export function createHistoryStore(deps: {
  kv: KeyValueStore
  hub: ChangeHub
  send(change: HistoryChange): Promise<unknown>
}): HistoryStore {
  const { kv, hub } = deps
  const change = (c: HistoryChange) =>
    void Promise.resolve()
      .then(() => deps.send(c))
      .then(
        (reply) => store.setState({ saveError: (reply as HistoryReply | undefined)?.error ?? null }),
        // Throws when the extension was updated under this page: the page needs a reload then.
        (e: unknown) => store.setState({ saveError: e instanceof Error ? e.message : String(e) }),
      )
  const store = createStore<HistoryState>(() => ({
    ...CLOSED,
    readOnly: false,
    saveError: null,
    log: (entry) => change({ type: 'historyLog', entry }),
    remove: (ids) => change({ type: 'historyRemove', ids }),
    clear: () => change({ type: 'historyClear' }),
  }))

  const open = () => {
    let closed = false
    let syncing = false
    let head: HistoryHead | null = null
    const blocks = new Map<number, HistoryEntry[]>()
    const stale = new Set([KEYS.history as string])
    const unread = new Set<number>()

    const show = (complete: boolean) => {
      if (closed || !head) return
      const older = Array.from({ length: head.blocks }, (_, i) => blocks.get((head?.blocks ?? 0) - 1 - i) ?? [])
      store.setState({ ready: true, complete, missing: unread.size > 0, entries: [head.entries, ...older].flat() })
    }
    const sync = async () => {
      if (syncing) return
      syncing = true
      try {
        while (stale.size > 0 && !closed) {
          const keys = new Set(stale)
          stale.clear()
          if (!head) store.setState({ readOnly: isFutureVersion(await kv.get(KEYS.version)) })
          const first = !head
          if (!head || keys.has(KEYS.history)) head = await readHead(kv)
          // The newest searches don't wait for the older ones.
          if (first && head.blocks > 0) show(false)
          for (const n of [...blocks.keys()]) if (n >= head.blocks) blocks.delete(n)
          for (const n of [...unread]) if (n >= head.blocks) unread.delete(n)
          const wanted = Array.from({ length: head.blocks }, (_, n) => n).filter(
            (n) => !blocks.has(n) || unread.has(n) || keys.has(blockKey(n)),
          )
          await Promise.all(
            wanted.map(async (n) => {
              try {
                blocks.set(n, await readBlock(kv, n))
                unread.delete(n)
              } catch {
                // The rest still shows. The next change tries this one again.
                unread.add(n)
              }
            }),
          )
          show(true)
        }
      } catch {
        // The storage doesn't answer. The next change tries again.
        stale.add(KEYS.history)
      } finally {
        syncing = false
      }
    }

    const off = hub((key) => {
      if (key !== KEYS.history && !key.startsWith(`${KEYS.history}:`)) return
      stale.add(key)
      void sync()
    })
    void sync()
    return () => {
      closed = true
      off()
      store.setState(CLOSED)
    }
  }

  return Object.assign(store, { open })
}
