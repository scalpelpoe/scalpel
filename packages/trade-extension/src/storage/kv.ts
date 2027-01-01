/// <reference types="chrome" />
export interface KeyValueStore {
  get<T>(k: string): Promise<T | undefined>
  set(k: string, v: unknown): Promise<void>
}

export interface RemovableStore extends KeyValueStore {
  remove(keys: string[]): Promise<void>
}

/** Subscribes to external writes (other tabs, the popup). Returns an unsubscribe function. */
export type ChangeHub = (listener: (key: string, newValue: unknown) => void) => () => void

export function createKv(area: chrome.storage.StorageArea): RemovableStore {
  return {
    async get<T>(k: string) {
      const r = await area.get(k)
      return r[k] as T | undefined
    },
    async set(k, v) {
      await area.set({ [k]: v })
    },
    async remove(keys) {
      await area.remove(keys)
    },
  }
}

export function createChromeHub(areaName: 'local' | 'sync' | 'session' = 'local'): ChangeHub {
  return (listener) => {
    const handler = (changes: Record<string, chrome.storage.StorageChange>, name: string) => {
      if (name !== areaName) return
      for (const [k, c] of Object.entries(changes)) listener(k, c.newValue)
    }
    chrome.storage.onChanged.addListener(handler)
    return () => chrome.storage.onChanged.removeListener(handler)
  }
}
