// Type-only: makes the matcher augmentation (toBeInTheDocument et al) visible to
// .test.tsx files at compile time without loading the package.
import type {} from '@testing-library/jest-dom'

// Loading jest-dom costs ~250ms per file on Windows, and most test files run in
// the node env, where its DOM matchers have nothing to act on.
if (typeof document !== 'undefined') await import('@testing-library/jest-dom')

function installLocalStorageShim(): void {
  const store = new Map<string, string>()
  const localStorageShim: Storage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorageShim,
  })
}

if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') {
  installLocalStorageShim()
}
