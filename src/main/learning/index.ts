// src/main/learning/index.ts
import {
  type ItemOverrides,
  NO_OVERRIDES,
  type OverrideListEntry,
  type OverrideScopeKind,
  type OverrideTarget,
  type PriceCheckOverride,
} from '@shared/price-check-overrides'
import Store from 'electron-store'
import type { AppSettings, PoeItem } from '@shared/types'
import type { StatFilter } from '../trade/trade'
import type { AdaptiveMode, CounterRecord } from './types'
import { LEARNING_BASELINE_VERSION, needsBaselineReset, rebaseline } from './baseline'
import { deriveLearningContext, GLOBAL_KEY } from './context-key'
import { CounterStore, type LearningPersistence } from './counter-store'
import { captureObservation, computeLearnedDecisions } from './engine'
import { forgetListed, listLearned } from './learned-list'
import { overrideName } from './override-names'
import { overrideScopesFor } from './override-scopes'
import { migratePins, PriceCheckOverrideStore } from './price-check-overrides'

let counterStore: CounterStore | null = null
let overrideStore: PriceCheckOverrideStore | null = null
let settingsRef: Store<AppSettings> | null = null
const sessionItems = new Map<number, PoeItem>()
let sessionSeq = 0
// Cap cached in-flight price-check sessions; covers rapid successive hotkeys without unbounded growth.
const MAX_SESSIONS = 8

function logLearningError(where: string, err: unknown): void {
  if (process.env.SCALPEL_DEBUG_LOG) console.error(`[learning] ${where} failed:`, err)
}

export function initLearning(settings: Store<AppSettings>, version: 1 | 2): void {
  settingsRef = settings
  sessionItems.clear()
  sessionSeq = 0
  const data = new Store<{
    buckets: Record<string, Record<string, CounterRecord>>
    /** Pins from before price-check overrides. Only read to migrate, and kept for a rollback. */
    overrides?: Record<string, Record<string, boolean>>
    priceCheckOverrides?: PriceCheckOverride[]
    baselineVersion?: number
  }>({
    name: `scalpel-learning-poe${version}`,
    defaults: { buckets: {} },
  })
  // One-time reset when defaults shift (see learning/baseline.ts). Runs before
  // CounterStore loads so the cleared buckets are what it reads. Touches
  // buckets ONLY - price-check overrides are explicit user intent and survive
  // baseline shifts deliberately.
  if (needsBaselineReset(data.get('baselineVersion'), LEARNING_BASELINE_VERSION)) {
    const kept = rebaseline(data.get('buckets') ?? {}, data.get('baselineVersion'), LEARNING_BASELINE_VERSION)
    data.set('buckets', kept)
    data.set('baselineVersion', LEARNING_BASELINE_VERSION)
  }
  const persistence: LearningPersistence = {
    load: () => data.get('buckets'),
    save: (b) => data.set('buckets', b),
  }
  counterStore = new CounterStore(persistence)
  if (!data.has('priceCheckOverrides')) data.set('priceCheckOverrides', migratePins(data.get('overrides') ?? {}))
  overrideStore = new PriceCheckOverrideStore({
    load: () => data.get('priceCheckOverrides'),
    save: (entries) => data.set('priceCheckOverrides', entries),
  })
}

export function getMode(): AdaptiveMode {
  return settingsRef?.get('adaptiveDefaultsMode') ?? 'eager'
}

/** Caches the item for the session and returns a session id to echo back on capture. */
export function beginSession(item: PoeItem): number {
  const id = ++sessionSeq
  sessionItems.set(id, item)
  if (sessionItems.size > MAX_SESSIONS) {
    const oldest = sessionItems.keys().next().value
    if (oldest !== undefined) sessionItems.delete(oldest)
  }
  return id
}

/** Returns the engine's confident enable/disable opinions per chip. {} until initLearning, or on error. */
export function decisionsForSession(statFilters: StatFilter[], item: PoeItem): Record<string, boolean> {
  if (!counterStore) return {}
  try {
    return computeLearnedDecisions(statFilters, item, getMode(), counterStore, Date.now())
  } catch (err) {
    logLearningError('decisionsForSession', err)
    return {}
  }
}

export function recordSession(
  sessionId: number,
  chips: Array<{ id: string; type: string; enabled: boolean; base?: boolean }>,
): void {
  if (!counterStore) return
  const item = sessionItems.get(sessionId)
  if (!item) return
  try {
    captureObservation(item, chips, counterStore, Date.now()) // captures in all modes incl off
  } catch (err) {
    logLearningError('recordSession', err)
  }
}

/** The session item's scopes and every override saved at them. */
export function getOverrides(sessionId: number): ItemOverrides {
  const item = sessionItems.get(sessionId)
  if (!item || !overrideStore) return NO_OVERRIDES
  try {
    const scopes = overrideScopesFor(item)
    return { scopes, entries: overrideStore.forScopes(scopes) }
  } catch (err) {
    logLearningError('getOverrides', err)
    return NO_OVERRIDES
  }
}

/** The scope's value comes from the session item, so a scope it doesn't have is ignored. */
export function setOverride(
  sessionId: number,
  kind: OverrideScopeKind,
  target: OverrideTarget,
  enabled: boolean,
  text: string,
): ItemOverrides {
  const scope = getOverrides(sessionId).scopes.find((s) => s.kind === kind)
  if (scope) {
    try {
      overrideStore?.set({ ...target, scope: scope.kind, value: scope.value, enabled, text })
    } catch (err) {
      logLearningError('setOverride', err)
    }
  }
  return getOverrides(sessionId)
}

export function clearOverride(sessionId: number, kind: OverrideScopeKind, target: OverrideTarget): ItemOverrides {
  const scope = getOverrides(sessionId).scopes.find((s) => s.kind === kind)
  if (scope) {
    try {
      overrideStore?.clearScope(scope, target)
    } catch (err) {
      logLearningError('clearOverride', err)
    }
  }
  return getOverrides(sessionId)
}

/** Forgets what was learned about a filter at the item's specific rungs. The global rung stays:
 *  it shapes other items, and decisions gate on specific-rung evidence anyway. */
export function forgetLearned(sessionId: number, chipId: string): void {
  const item = sessionItems.get(sessionId)
  if (!item || !counterStore) return
  try {
    const rungs = deriveLearningContext(item).rungKeys.filter((k) => k !== GLOBAL_KEY)
    counterStore.resetChip(rungs, chipId)
  } catch (err) {
    logLearningError('forgetLearned', err)
  }
}

/** Everything that changes a default: saved overrides, and learned preferences that no override beats.
 *  Oldest first, with learned ones before all overrides. */
export function listOverrides(): OverrideListEntry[] {
  if (!overrideStore) return []
  try {
    const saved = overrideStore.all()
    const beaten = (l: PriceCheckOverride): boolean =>
      saved.some(
        (o) =>
          o.id === l.id &&
          o.option === undefined &&
          (o.scope === 'all' || (o.scope === l.scope && o.value === l.value)),
      )
    const learned = counterStore ? listLearned(counterStore, getMode(), Date.now()).filter((l) => !beaten(l)) : []
    return [
      ...learned.map((l) => ({ ...l, name: overrideName(l), learned: true as const })),
      ...saved.map((e) => ({ ...e, name: overrideName(e) })),
    ]
  } catch (err) {
    logLearningError('listOverrides', err)
    return []
  }
}

/** Flips a saved override. Does nothing if it has been removed. */
export function updateOverride(entry: PriceCheckOverride): OverrideListEntry[] {
  try {
    overrideStore?.update(entry)
  } catch (err) {
    logLearningError('updateOverride', err)
  }
  return listOverrides()
}

/** Turns a learned preference into the player's own choice. */
export function adoptLearned(entry: PriceCheckOverride): OverrideListEntry[] {
  try {
    overrideStore?.set(entry)
    if (counterStore) forgetListed(counterStore, entry)
  } catch (err) {
    logLearningError('adoptLearned', err)
  }
  return listOverrides()
}

export function forgetLearnedEntries(entries: PriceCheckOverride[]): void {
  try {
    for (const e of entries) if (counterStore) forgetListed(counterStore, e)
  } catch (err) {
    logLearningError('forgetLearnedEntries', err)
  }
}

export function removeOverrides(entries: PriceCheckOverride[]): OverrideListEntry[] {
  try {
    overrideStore?.remove(entries)
  } catch (err) {
    logLearningError('removeOverrides', err)
  }
  return listOverrides()
}

export function resetLearning(scope: 'all' | { rarity: string; itemClass: string }): void {
  if (!counterStore) return
  if (scope === 'all') counterStore.reset()
  else counterStore.resetByPrefix(`${scope.rarity}|${scope.itemClass}`)
}
