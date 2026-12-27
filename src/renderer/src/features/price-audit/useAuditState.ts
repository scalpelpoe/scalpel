import { useEffect, useRef, useState } from 'react'
import type { FilterBlock, PoeItem, TierGroup, TierSibling } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'
import { usePoeVersion } from '../../shared/poe-version-context'
import { type AuditItem, calcMaxDust, formatTierLabel, iconMap } from './constants'
import {
  type AuditMode,
  type AuditSplit,
  type AuditZone,
  NO_SPLIT,
  batchTargets,
  defaultTarget,
  isSplit,
  zoneOf,
} from './audit-split'

interface UseAuditStateArgs {
  block: FilterBlock
  blockIndex: number
  tierGroup?: TierGroup
  item: PoeItem
  /** Keep this tier on screen. The view otherwise follows the opened item, which
   *  may be one of the items that just moved. */
  onStay: (blockIndex: number) => void
}

export type AuditSideName = 'above' | 'below'

export interface MoveResult {
  side: AuditSideName
  ok: boolean
  message: string
  /** Undo step this move created. Undo only ever reverts the latest one. */
  historyId?: number
  /** The move itself failed and changed nothing, so it can be tried again. */
  canRetry?: boolean
}

/** One half of the move bar: the items on that side and where they can go. */
export interface AuditSide {
  name: AuditSideName
  items: AuditItem[]
  targets: TierSibling[]
  target: TierSibling | null
  setTarget: (blockIndex: number) => void
  result: MoveResult | null
  /** Set on the most recent move only. */
  undo?: () => Promise<void>
  move: () => Promise<void>
}

export interface AuditState {
  items: AuditItem[]
  loading: boolean
  loadFailed: boolean
  retry: () => void
  divineRate: number
  mirrorRate: number
  baseTypes: string[]

  mode: AuditMode
  setMode: (mode: AuditMode) => void
  split: AuditSplit
  setSplit: (change: Partial<AuditSplit>) => void
  active: boolean

  isEmpty: boolean
  isUniqueTier: boolean
  hasDust: boolean
  hasPrices: boolean
  /** Items just left this tier, so the bar holds an Undo even if nothing priced is left. */
  justMoved: boolean
  priceRange: { min: number; max: number }
  dustRange: { min: number; max: number }

  zones: Record<AuditZone, AuditItem[]>
  above: AuditSide
  below: AuditSide
  busy: boolean
}

// Survive leaving the audit and coming back. Splits belong to one tier; the mode
// is how the player is working, so it carries across tiers.
const savedSplits = new Map<string, AuditSplit>()
let savedMode: AuditMode = 'price'

/**
 * Report what a batch move actually did. A tier never gives up its last named
 * base -- deleting the emptied `BaseType` line would widen it to everything its
 * remaining conditions allow -- so "move all of these" can legitimately leave
 * one behind, and claiming the full count would be a lie.
 */
function describeMove(count: number, target: TierSibling, stranded: string[]): string {
  const tier = formatTierLabel(target.tier)
  const moved = target.visibility === 'Hide' ? m.audit_moved_hidden({ count, tier }) : m.audit_moved({ count, tier })
  return stranded.length > 0 ? `${moved}. ${m.audit_stranded({ items: stranded.join(', ') })}` : moved
}

function rangeOf(values: (number | null)[]): { min: number; max: number } {
  const known = values.filter((v): v is number => v !== null)
  return known.length > 0 ? { min: Math.min(...known), max: Math.max(...known) } : { min: 0, max: 0 }
}

export function useAuditState({ block, blockIndex, tierGroup, item, onStay }: UseAuditStateArgs): AuditState {
  // Dust is a PoE1-only economy mechanic (Thaumaturgic Dust comes from Reverie
  // league / Kingsmarch). PoE2 items happen to share a handful of base-type
  // names with PoE1 so calcMaxDust would return non-null for them -- gate the
  // whole dust path on version to keep the audit view price-only in PoE2.
  const poeVersion = usePoeVersion()

  const tag = block.tierTag
  const tierKey = `${poeVersion}|${tag ? `${tag.typePath}|${tag.tier}` : blockIndex}`
  const baseTypes = block.conditions.filter((c) => c.type === 'BaseType').flatMap((c) => c.values)
  const baseTypesKey = baseTypes.join(',')
  const isUniqueTier = block.conditions.some((c) => c.type === 'Rarity' && c.values.includes('Unique'))

  const [priced, setPriced] = useState<AuditItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [divineRate, setDivineRate] = useState(0)
  const [mirrorRate, setMirrorRate] = useState(0)
  const [savedModeState, setModeState] = useState<AuditMode>(savedMode)
  const [splitState, setSplitState] = useState({ tierKey, split: savedSplits.get(tierKey) ?? NO_SPLIT })
  const [targets, setTargets] = useState<{ above?: number; below?: number }>({})
  const [results, setResults] = useState<{ tierKey: string; list: MoveResult[] }>({ tierKey, list: [] })
  const [busy, setBusy] = useState(false)

  const split = splitState.tierKey === tierKey ? splitState.split : (savedSplits.get(tierKey) ?? NO_SPLIT)
  const shownResults = results.tierKey === tierKey ? results.list : []
  const clearResults = (): void => setResults({ tierKey, list: [] })

  const setSplit = (change: Partial<AuditSplit>): void => {
    const next = { ...split, ...change }
    savedSplits.set(tierKey, next)
    setSplitState({ tierKey, split: next })
    clearResults()
  }
  const setMode = (mode: AuditMode): void => {
    savedMode = mode
    setModeState(mode)
    clearResults()
  }

  const request = useRef(0)
  const runAudit = async (): Promise<void> => {
    const id = ++request.current
    setLoading(true)
    setLoadFailed(false)
    try {
      const settings = await window.api.getSettings()
      const league = settings.activeProfile?.league ?? ''
      const prices = await window.api.batchLookupPrices(baseTypes, league, isUniqueTier)
      const rates = await window.api.batchLookupPrices(['Divine Orb', 'Mirror of Kalandra'], league)
      if (id !== request.current) return
      setDivineRate(rates['Divine Orb']?.chaosValue ?? 0)
      setMirrorRate(rates['Mirror of Kalandra']?.chaosValue ?? 0)
      setPriced(
        baseTypes.map((name) => ({
          name,
          chaosValue: prices[name]?.chaosValue ?? null,
          divineValue: prices[name]?.divineValue ?? undefined,
          dustValue: poeVersion === 1 && isUniqueTier ? (calcMaxDust(name) ?? null) : null,
          iconUrl: iconMap[name] ?? null,
        })),
      )
    } catch (err) {
      console.error('[PriceAudit] Failed:', err)
      if (id === request.current) setLoadFailed(true)
    }
    if (id === request.current) setLoading(false)
  }

  useEffect(() => {
    if (baseTypes.length > 0) void runAudit()
  }, [tierKey, baseTypesKey])

  // Prices arrive a moment after the tier changes, so drop rows it no longer names
  // instead of blanking the list while they load.
  const named = new Set(baseTypes)
  const items = priced.filter((i) => named.has(i.name))

  const hasDust = isUniqueTier && items.some((i) => i.dustValue !== null)
  const mode: AuditMode = hasDust ? savedModeState : 'price'

  const zones: Record<AuditZone, AuditItem[]> = { above: [], middle: [], below: [], missing: [] }
  const sortValue = (i: AuditItem): number => (mode === 'dust' ? i.dustValue : i.chaosValue) ?? i.chaosValue ?? -1
  for (const i of [...items].sort((a, b) => sortValue(b) - sortValue(a))) zones[zoneOf(i, split, mode)].push(i)

  // Moving items out can take the cheapest or dearest one with it. Hold the scale
  // until the player touches a slider again, so the thumb stays where they left it.
  const ranges = useRef({ price: rangeOf([]), dust: rangeOf([]) })
  if (shownResults.length === 0)
    ranges.current = { price: rangeOf(items.map((i) => i.chaosValue)), dust: rangeOf(items.map((i) => i.dustValue)) }

  const siblings = tierGroup?.siblings ?? []
  const at = siblings.findIndex((s) => s.blockIndex === blockIndex)

  const side = (name: AuditSideName): AuditSide => {
    const inOrder = at < 0 ? [] : name === 'above' ? siblings.slice(0, at) : siblings.slice(at + 1)
    const sideTargets = batchTargets(inOrder, block)
    const target =
      sideTargets.find((s) => s.blockIndex === targets[name]) ??
      defaultTarget(name === 'above' ? [...sideTargets].reverse() : sideTargets)
    const result = shownResults.filter((r) => r.side === name).pop() ?? null
    const latest = shownResults.filter((r) => r.ok).pop()

    const report = (next: MoveResult): void =>
      setResults({ tierKey, list: [...shownResults.filter((r) => r.ok), next] })

    const move = async (): Promise<void> => {
      if (!target || zones[name].length === 0 || busy) return
      setBusy(true)
      onStay(blockIndex)
      const names = zones[name].map((i) => i.name)
      const res = await window.api.batchMoveItemTier(names, blockIndex, target.blockIndex, JSON.stringify(item))
      const historyId = res.ok ? (await window.api.getHistory())[0]?.id : undefined
      if (!res.ok) console.error('[PriceAudit] Move failed:', res.error)
      setBusy(false)
      report({
        side: name,
        ok: res.ok,
        message: res.ok ? describeMove(res.moved ?? names.length, target, res.stranded ?? []) : m.audit_move_failed(),
        historyId,
        canRetry: !res.ok,
      })
    }

    const undo = async (): Promise<void> => {
      if (busy || !result) return
      setBusy(true)
      // Undo reverts the newest edit, so make sure that is still this move.
      const current = (await window.api.getHistory())[0]?.id === result.historyId
      const res = current ? await window.api.undoEdit(JSON.stringify(item)) : null
      setBusy(false)
      if (res?.ok) setResults({ tierKey, list: shownResults.filter((r) => r !== result) })
      else report({ side: name, ok: false, message: res?.error ?? m.audit_undo_changed() })
    }

    return {
      name,
      items: zones[name],
      targets: sideTargets,
      target,
      setTarget: (index) => setTargets((t) => ({ ...t, [name]: index })),
      result,
      undo: result?.ok && result === latest && result.historyId !== undefined ? undo : undefined,
      move,
    }
  }

  return {
    items,
    loading: loading && items.length === 0,
    loadFailed: loadFailed && items.length === 0,
    retry: () => void runAudit(),
    divineRate,
    mirrorRate,
    baseTypes,
    mode,
    setMode,
    split,
    setSplit,
    active: isSplit(split, mode),
    isEmpty: baseTypes.length === 0,
    isUniqueTier,
    hasDust,
    hasPrices: items.some((i) => i.chaosValue !== null || i.dustValue !== null),
    justMoved: shownResults.length > 0,
    priceRange: ranges.current.price,
    dustRange: ranges.current.dust,
    zones,
    above: side('above'),
    below: side('below'),
    busy,
  }
}
