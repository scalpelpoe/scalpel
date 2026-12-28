import { resolveTierLadder } from '@shared/data/tiers/resolve'
import { SCHEMA_VERSION } from '@shared/data/tiers/schema'
import type { TierDataset } from '@shared/data/tiers/types'
import { TIER_DATA_BASE_URL, TIER_DATA_MANIFEST_URL } from '@shared/endpoints'
import type { Game } from '../site/location'
import {
  createRemoteJson,
  isObj,
  REMOTE_FAILURE_BACKOFF_MS,
  REMOTE_TTL_MS,
  type RemoteDeps,
  type RemoteJson,
} from './remote-json'

/**
 * Tier dataset access for the background (R28): the content script never holds the 2.8 MB
 * PoE1 file. It sends mod ranges, the background resolves them against the dataset and
 * answers the ladder size only.
 */
export type TierDeps = RemoteDeps

export const TIER_TTL_MS = REMOTE_TTL_MS
export const TIER_FAILURE_BACKOFF_MS = REMOTE_FAILURE_BACKOFF_MS

/** kv keys where builds before I4 kept the whole file; the background removes them on start. */
export const LEGACY_TIER_DATA_KEYS = ['tiers:data:poe1', 'tiers:data:poe2'] as const

/** Shape-valid and compatible with this build's resolver (the same gate as Scalpel's refreshTierData). */
function isDataset(v: unknown): v is TierDataset {
  return (
    isObj(v) && v.schemaVersion === SCHEMA_VERSION && Array.isArray(v.mods) && Array.isArray(v.pools) && isObj(v.bases)
  )
}

/** One cache per deps object (the background has one; tests make their own). */
const remotes = new WeakMap<TierDeps, RemoteJson<TierDataset>>()

/**
 * The tier dataset for a game: memory, then the blob cache, then the remote file behind the manifest.
 * Cached 6 hours; null when nothing valid is available. Never throws.
 */
export function getTierData(game: Game, deps: TierDeps): Promise<TierDataset | null> {
  let remote = remotes.get(deps)
  if (!remote) {
    remote = createRemoteJson({
      name: 'tiers',
      manifestUrl: TIER_DATA_MANIFEST_URL,
      fileUrl: (g) => `${TIER_DATA_BASE_URL}tiers-${g}.json`,
      schemaVersion: SCHEMA_VERSION,
      isValid: isDataset,
      deps,
    })
    remotes.set(deps, remote)
  }
  return remote.get(game)
}

// --- tierContext message -------------------------------------------------------------

export interface TierContextMod {
  /** Reply key: the mod's stat id (`explicit.stat_N`). */
  statId: string
  affixName: string | null
  /** The site's tier label, "P5" or "S3". */
  tier: string
  /** Per-stat roll ranges (API `magnitudes`). */
  ranges: Array<{ min: number; max: number }>
  /** True for "Adds # to #" style mods, whose two stats are one trade-averaged value. */
  aggregated: boolean
}

export interface TierContextRequest {
  type: 'tierContext'
  game: Game
  items: Array<{ listingId: string; baseType: string; mods: TierContextMod[] }>
}

/** `{[listingId]: {[statId]: {count}}}`: how many distinct tiers the mod's group has. Rank is the site's own. */
export type TierContextReply = Record<string, Record<string, { count: number }>>

export const TIER_CONTEXT_MAX_ITEMS = 200
const MAX_MODS = 40
const MAX_RANGES = 6

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export const MAX_ID_LENGTH = 128
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
/** An id that is safe to use as an object key: bounded, and never an Object.prototype name (I2). */
export const isSafeKey = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH && !RESERVED_KEYS.has(v)

/** Structural check of an untrusted message (the page can forge tap data upstream of it). */
export function isTierContextRequest(m: unknown): m is TierContextRequest {
  if (!isObj(m) || m.type !== 'tierContext' || (m.game !== 'poe1' && m.game !== 'poe2') || !Array.isArray(m.items))
    return false
  if (m.items.length > TIER_CONTEXT_MAX_ITEMS) return false
  return m.items.every(
    (it) =>
      isObj(it) &&
      isSafeKey(it.listingId) &&
      typeof it.baseType === 'string' &&
      Array.isArray(it.mods) &&
      it.mods.length <= MAX_MODS &&
      it.mods.every(
        (mod) =>
          isObj(mod) &&
          isSafeKey(mod.statId) &&
          (mod.affixName === null || typeof mod.affixName === 'string') &&
          typeof mod.tier === 'string' &&
          typeof mod.aggregated === 'boolean' &&
          Array.isArray(mod.ranges) &&
          mod.ranges.length > 0 &&
          mod.ranges.length <= MAX_RANGES &&
          mod.ranges.every((r) => isObj(r) && finite(r.min) && finite(r.max)),
      ),
  )
}

const TIER_LABEL = /^[PS](\d+)$/

/** Per dataset and base: affix name -> the groups holding an affix of that name (built once, not per mod). */
const groupsByName = new WeakMap<TierDataset, Map<string, Map<string, Record<string, number[]>[]>>>()

function groupsNamed(data: TierDataset, baseType: string, name: string): Record<string, number[]>[] {
  let byBase = groupsByName.get(data)
  if (!byBase) groupsByName.set(data, (byBase = new Map()))
  let byName = byBase.get(baseType)
  if (!byName) {
    byBase.set(baseType, (byName = new Map()))
    const poolIdx = data.bases[baseType]
    const groups = poolIdx === undefined ? undefined : data.pools[poolIdx]
    for (const [g, idxList] of Object.entries(groups ?? {})) {
      for (const n of new Set(idxList.map((i) => data.mods[i]?.n).filter(Boolean))) {
        const list = byName.get(n) ?? []
        list.push({ [g]: idxList })
        byName.set(n, list)
      }
    }
  }
  return byName.get(name) ?? []
}

/**
 * Ladder for the one group that holds this affix name and matches its range, so a range shared
 * with another stat's group (e.g. 40-54) cannot win by iteration order. Without a name, in a
 * locale whose names differ, or when more than one group matches, nothing is guessed (null).
 */
function ladderFor(data: TierDataset, baseType: string, mod: TierContextMod, advTier: number) {
  if (!mod.affixName) return null
  const found = []
  for (const only of groupsNamed(data, baseType, mod.affixName)) {
    const view: TierDataset = { ...data, bases: { [baseType]: 0 }, pools: [only] }
    const ladder = resolveTierLadder(view, baseType, mod.ranges, advTier, mod.aggregated, mod.affixName)
    if (ladder) found.push(ladder)
  }
  return found.length === 1 ? found[0] : null
}

/**
 * Resolves each mod's ladder size. The site's own tier label is authoritative for rank (R29), so
 * the reply carries only `count`: the distinct named tiers of the matched group, deduplicated by
 * (affix name, range) because ladders repeat a tier at several item levels and hold nameless
 * special-domain entries. A mod is omitted when the base is unknown, no single group matches, it is
 * hybrid, a name repeats at different ranges, or its site tier exceeds the count (the ladder cannot be trusted for it).
 */
export function resolveTierContext(data: TierDataset, req: TierContextRequest): TierContextReply {
  // Keys come from page-forgeable data: prototype-less maps, so "__proto__" is just a key.
  const out: TierContextReply = Object.create(null)
  for (const item of req.items) {
    for (const mod of item.mods) {
      const n = TIER_LABEL.exec(mod.tier)?.[1]
      const advTier = n === undefined ? 0 : Number(n)
      if (advTier < 1) continue
      const ladder = ladderFor(data, item.baseType, mod, advTier)
      if (!ladder) continue
      const matched = ladder.tiers.find((t) => t.tier === advTier)
      if (!matched || matched.name !== mod.affixName) continue
      const distinct = new Set<string>()
      for (const t of ladder.tiers) if (t.name) distinct.add(`${t.name}|${t.range.min}|${t.range.max}`)
      const count = distinct.size
      // The same name at several different ranges is more than one affix sharing a group:
      // the ladder cannot say how many tiers there are.
      if (count !== new Set(ladder.tiers.filter((t) => t.name).map((t) => t.name)).size) continue
      if (advTier > count) continue
      ;(out[item.listingId] ??= Object.create(null))[mod.statId] = { count }
    }
  }
  return out
}
