import type { Listing } from '../listings/types'
import type { Settings } from '../settings/store'
import type { TradeLocation } from '../site/location'
import type { SiteSelectors } from '../site/selectors'
import { featureHealth } from './health'

export interface EnhancerContext {
  location: TradeLocation
  selectors: SiteSelectors
  settings: Settings
  searchQuery: unknown | null
}

export interface Enhancer {
  /** Matches a key of `Settings['enhancers']` when the feature is user-toggleable. */
  name: string
  /** All precomputation lives here; `apply` only looks up. */
  prepare?(ctx: EnhancerContext): Promise<void> | void
  /** Decorate with DOM APIs and textContent only, never innerHTML (listing strings are untrusted). */
  apply(row: HTMLElement, listing: Listing, ctx: EnhancerContext): void
  cleanup?(row: HTMLElement): void
}

const report = (name: string, err: unknown) => featureHealth.getState().report(name, err)

/** Settings gate: only an explicit `false` disables an enhancer. */
export const isEnabled = (e: Enhancer, ctx: EnhancerContext): boolean =>
  (ctx.settings.enhancers as Record<string, boolean | undefined>)[e.name] !== false

export async function runPrepare(enhancers: Enhancer[], ctx: EnhancerContext): Promise<void> {
  await Promise.all(
    enhancers.map(async (e) => {
      try {
        await e.prepare?.(ctx)
      } catch (err) {
        report(e.name, err)
      }
    }),
  )
}

export function runApply(enhancers: Enhancer[], row: HTMLElement, listing: Listing, ctx: EnhancerContext): void {
  for (const e of enhancers) {
    if (!isEnabled(e, ctx)) continue
    try {
      e.apply(row, listing, ctx)
    } catch (err) {
      report(e.name, err)
    }
  }
}

export function runCleanup(enhancers: Enhancer[], row: HTMLElement): void {
  for (const e of enhancers) {
    try {
      e.cleanup?.(row)
    } catch (err) {
      report(e.name, err)
    }
  }
}
