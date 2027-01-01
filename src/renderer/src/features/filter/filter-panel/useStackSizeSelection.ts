import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { isStackTier } from '@shared/stack-tiers'
import type { StackSizeBreakpoint } from '@shared/types'

// Module scope because the overlay remounts the panel on every data push, and
// that push and the edit reply can arrive in either order.
let wanted: { baseType: string; size: number; editedFrom: StackSizeBreakpoint[] | undefined } | null = null
const listeners = new Set<() => void>()

function setWanted(next: typeof wanted): void {
  wanted = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Keep the stack slider on a size the player just added or edited, once the data
 * holds it. Call after `useBreakpointHoming` so this selection wins. Returns the
 * callback that names the size.
 */
export function useStackSizeSelection(
  baseType: string,
  breakpoints: StackSizeBreakpoint[] | undefined,
  onSelect: (index: number) => void,
): (size: number) => void {
  const pending = useSyncExternalStore(subscribe, () => wanted)

  useEffect(() => {
    if (pending?.baseType !== baseType) return
    // The data from before the edit can already hold this size, and is about to go.
    if (breakpoints === pending.editedFrom) return
    const idx = breakpoints?.findIndex(
      (bp) => bp.min === pending.size && bp.activeMatch && isStackTier(bp.activeMatch.block),
    )
    if (idx === undefined || idx < 0) return
    setWanted(null)
    onSelect(idx)
  }, [pending, breakpoints])

  return useCallback((size: number) => setWanted({ baseType, size, editedFrom: breakpoints }), [baseType, breakpoints])
}
