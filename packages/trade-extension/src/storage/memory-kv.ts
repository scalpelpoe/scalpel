import type { ChangeHub, KeyValueStore } from './kv'

/**
 * In-memory KeyValueStore plus a hub that mimics chrome.storage.onChanged:
 * fires for every write, including the writer's own, asynchronously. For tests, and for
 * what a dev build must not share with a release build.
 * `pause()` holds notifications until `release()` to simulate delayed echoes.
 */
export function createMemoryStorage() {
  const data = new Map<string, unknown>()
  const listeners = new Set<(k: string, v: unknown) => void>()
  let paused = false
  let queue: Array<() => void> = []
  const kv: KeyValueStore = {
    async get<T>(k: string) {
      return data.has(k) ? (structuredClone(data.get(k)) as T) : undefined
    },
    async set(k, v) {
      const copy = structuredClone(v)
      data.set(k, copy)
      const notify = () => {
        for (const l of [...listeners]) l(k, structuredClone(copy))
      }
      if (paused) queue.push(notify)
      else queueMicrotask(notify)
    },
  }
  const hub: ChangeHub = (l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }
  return {
    kv,
    hub,
    data,
    pause() {
      paused = true
    },
    release() {
      paused = false
      const q = queue
      queue = []
      for (const n of q) n()
    },
  }
}
