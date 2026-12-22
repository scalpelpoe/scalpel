import { createStore } from 'zustand/vanilla'

export interface FeatureHealthState {
  failures: Record<string, string>
  report(name: string, err: unknown): void
  /** Forgets a feature's failure (it recovered). */
  clear(name: string): void
}

/** Last failure message per feature, so a UI can show which enhancer is broken. */
export const featureHealth = createStore<FeatureHealthState>((set) => ({
  failures: {},
  report: (name, err) =>
    set((s) => ({ failures: { ...s.failures, [name]: err instanceof Error ? err.message : String(err) } })),
  clear: (name) =>
    set((s) => {
      if (!(name in s.failures)) return s
      const { [name]: _gone, ...rest } = s.failures
      return { failures: rest }
    }),
}))
