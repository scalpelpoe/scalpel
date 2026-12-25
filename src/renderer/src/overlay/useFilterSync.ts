import { useCallback, useEffect, useRef, useState } from 'react'
import type { FilterSyncStatus } from '@shared/filter-sync'
import { m } from '@shared/paraglide/messages.js'

const MESSAGE_MS = 10_000

export interface FilterSync {
  /** Null until the main process has answered. */
  status: FilterSyncStatus | null
  /** Result of the last action, shown for a few seconds. */
  message: string | null
  /** An action is waiting on the main process. */
  busy: boolean
  /** The online filter is the one active in game, so edits are refused. */
  locked: boolean
  recheck: () => void
  /** Select the online filter in game so the game downloads its newest version. */
  sync: () => Promise<void>
  /** Apply a downloaded update, if any, and select the local copy again. */
  finish: () => Promise<void>
}

export function useFilterSync(filterPath: string | undefined): FilterSync {
  const [status, setStatus] = useState<FilterSyncStatus | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const recheck = useCallback(() => {
    window.api
      .getOnlineSyncStatus()
      .then(setStatus)
      .catch(() => setStatus(null))
  }, [])

  useEffect(() => {
    setStatus(null)
    if (!filterPath) return
    recheck()
    const unsubs = [window.api.onOnlineSyncState(setStatus), window.api.onOnlineFilterChanged(recheck)]
    window.addEventListener('focus', recheck)
    return () => {
      for (const unsub of unsubs) unsub()
      window.removeEventListener('focus', recheck)
    }
  }, [filterPath, recheck])

  useEffect(
    () => () => {
      if (messageTimer.current) clearTimeout(messageTimer.current)
    },
    [],
  )

  const showMessage = (text: string | null): void => {
    if (messageTimer.current) clearTimeout(messageTimer.current)
    setMessage(text)
    if (text) messageTimer.current = setTimeout(() => setMessage(null), MESSAGE_MS)
  }

  const run = async (action: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    showMessage(null)
    try {
      showMessage(await action())
    } catch {
      showMessage(m.filterbanner_action_failed())
    } finally {
      setBusy(false)
      recheck()
    }
  }

  const sync = (): Promise<void> =>
    run(async () => {
      const result = await window.api.checkForOnlineUpdate()
      return result.ok ? null : m.filterbanner_action_failed()
    })

  const finish = (): Promise<void> =>
    run(async () => {
      const result = await window.api.quickUpdateFilter()
      if (!result.ok) return m.filterbanner_action_failed()
      // No stats means there was nothing to apply, only the switch back.
      if (!result.stats) return null
      const failed = result.unresolved?.length ?? 0
      if (failed === 1) return m.filterbanner_edits_not_reapplied_one({ count: failed })
      if (failed > 0) return m.filterbanner_edits_not_reapplied({ count: failed })
      const changes = result.stats.userOnly
      if (changes === 1) return m.filterbanner_changes_reapplied_one({ changes })
      return changes > 0 ? m.filterbanner_changes_reapplied({ changes }) : m.filterbanner_filter_updated()
    })

  return { status, message, busy, locked: !!status && status.phase !== 'idle', recheck, sync, finish }
}
