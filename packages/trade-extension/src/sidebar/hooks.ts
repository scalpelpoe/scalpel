import { useEffect, useReducer } from 'react'
import { useStore } from 'zustand'
import { t } from '../messages'
import type { Game, TradeLocation } from '../site/location'
import type { PersistedBase, PersistedStore } from '../storage/persist'
import type { SidebarEnv } from './env'

export interface StoreStatus {
  ready: boolean
  readOnly: boolean
  saveError: string | null
  /** Mutations will not throw. Drive every action's `disabled` from this. */
  writable: boolean
}

export function useStoreStatus<S extends PersistedBase>(store: PersistedStore<S>): StoreStatus {
  const ready = useStore(store, (s) => s.ready)
  const readOnly = useStore(store, (s) => s.readOnly)
  const saveError = useStore(store, (s) => s.saveError)
  return { ready, readOnly, saveError, writable: ready && !readOnly }
}

/** Store mutations throw before hydrate and when read-only; the UI already disables those paths and shows a banner. */
export function attempt(fn: () => void): void {
  try {
    fn()
  } catch {
    // covered by the store banner
  }
}

/** Re-renders on route and search changes, returning the current page and query. */
export function usePage(env: SidebarEnv): { location: TradeLocation | null; query: unknown | null; game: Game } {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => env.subscribe(bump), [env])
  const location = env.getLocation()
  return { location, query: env.getQuery(), game: location?.game ?? 'poe1' }
}

/** "now" granularity is a minute, which is all relative times need. */
export function useMinuteTick(): void {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const id = setInterval(bump, 60_000)
    return () => clearInterval(id)
  }, [])
}

export function relativeTime(iso: string, now: number): string {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return ''
  const mins = Math.floor((now - then) / 60_000)
  if (mins < 1) return t('history_just_now')
  if (mins < 60) return t('history_minutes_ago', { n: mins })
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t('history_hours_ago', { n: hours })
  return t('history_days_ago', { n: Math.floor(hours / 24) })
}
