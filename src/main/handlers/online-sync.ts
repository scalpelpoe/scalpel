import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ipcMain } from 'electron'
import type Store from 'electron-store'
import type { AppSettings } from '@shared/types'
import { getBaselineByLocalPath, saveBaseline } from '../baselines'
import { clearIntents, getIntents } from '../filter/intent-recorder'
import { replayIntents } from '../filter/intent-replay'
import { applyLocalNameHeader } from '../filter/local-name'
import { carryStackTiers } from '../filter/stack-tiers'
import { writeFilterSelective } from '../filter/writer'
import { handleFilterEdit } from '../filter/sync-lock'
import { onFilterLogEvent } from '../client-log/filter-log'
import { loadFilter, onFilterLoaded } from '../filter-state'
import {
  cancelFilterSync,
  finishFilterSync,
  getFilterSyncStatus,
  type OnlineFilterRef,
  setFilterSyncListener,
  startFilterSync,
} from '../filter-sync'
import { getOverlayWindow, switchFilterInGame } from '../overlay'
import { saveVersion } from '../update/versions'
import { getProfileBackedSetting } from '../profiles/profile-settings'

const readLocal = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf-8') : '')

/** Put the stack sizes of `previous` back into the freshly written file at `path`.
 *  Returns a note for each currency whose sizes had to be left out. */
function restoreStackTiers(previous: string, path: string): string[] {
  const written = readFileSync(path, 'utf-8')
  const { content, dropped } = carryStackTiers(previous, written)
  if (content !== written) writeFileSync(path, content, 'utf-8')
  return dropped.map((base) => `Removed your ${base} stack sizes: the updated filter no longer lists it.`)
}

/** Rewrite the active local copy from the new online version, with the user's
 *  recorded edits replayed on top. */
function applyUpstream(
  ref: OnlineFilterRef,
  upstreamContent: string,
): { reapplied: number; skippedForValidity: number; unresolved: string[] } {
  // Keep the local copy's "-local" #name header (matching import); the
  // baseline below still stores the original upstream content.
  const localContent = applyLocalNameHeader(upstreamContent, ref.localFileName)
  const intentLog = getIntents()
  const reapplied = intentLog.intents.length
  const previous = readLocal(ref.localPath)

  let skippedForValidity = 0
  let unresolved: string[] = []
  if (reapplied === 0) {
    writeFileSync(ref.localPath, localContent, 'utf-8')
  } else {
    const result = replayIntents(localContent, ref.localPath, intentLog, { forceApply: true })
    const { fallbackBlocks } = writeFilterSelective(result.filter, result.modifiedBlocks, result.removedBlocks)
    skippedForValidity = fallbackBlocks.length
    unresolved = result.conflicts.map((c) => c.description)
    if (fallbackBlocks.length > 0 && process.env.SCALPEL_DEBUG_LOG) {
      console.warn(
        '[online-sync] quick-update dropped edits to keep filter valid:',
        fallbackBlocks.map((i) => result.filter.blocks[i].tierTag ?? `block ${i}`),
      )
    }
  }

  unresolved.push(...restoreStackTiers(previous, ref.localPath))

  saveBaseline(ref.name, upstreamContent, join(ref.onlineDir, ref.id), ref.localPath)
  saveVersion(ref.localPath, false, 'Online Filter Merged')
  loadFilter(ref.localPath, 'Online Filter Merged')
  return { reapplied, skippedForValidity, unresolved }
}

export function register(store: Store<AppSettings>): void {
  // The game logs every followed filter at once, so batch the updates.
  let broadcastTimer: NodeJS.Timeout | null = null
  const broadcast = (): void => {
    broadcastTimer ??= setTimeout(() => {
      broadcastTimer = null
      const win = getOverlayWindow()
      if (win && !win.isDestroyed()) win.webContents.send('online-sync-state', getFilterSyncStatus(store))
    }, 50)
  }
  setFilterSyncListener(broadcast)
  onFilterLoaded(broadcast)
  onFilterLogEvent(broadcast)

  ipcMain.handle(
    'import-online-filter',
    (
      _event,
      sourcePath: string,
      filterName: string,
      targetDir: string,
      force = false,
    ): { ok: boolean; path?: string; error?: string; conflict?: boolean } => {
      try {
        const safeName = filterName.replace(/[<>:"/\\|?*]/g, '_')
        const localName = `${safeName}-local`
        const targetPath = join(targetDir, `${localName}.filter`)
        // Warn if a local copy already exists (may contain user edits)
        if (!force && existsSync(targetPath)) {
          return { ok: false, conflict: true }
        }
        // Read original online content and store as baseline for future merges
        const originalContent = readFileSync(sourcePath, 'utf-8')
        saveBaseline(filterName, originalContent, sourcePath, targetPath)
        // Copy file and update #name: header so PoE recognises the local copy
        const content = applyLocalNameHeader(originalContent, localName)
        writeFileSync(targetPath, content, 'utf-8')
        clearIntents()
        // Set as active filter
        return { ok: true, path: targetPath }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )

  // The in-game switch aborts rather than injecting when PoE isn't focused or
  // the clipboard isn't ours, so every caller reports that instead of throwing.
  ipcMain.handle('switch-ingame-filter', async (_event, filterName: string, currentFilter?: string) => {
    try {
      await switchFilterInGame(filterName, currentFilter)
      cancelFilterSync()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  ipcMain.handle('check-online-update', () => startFilterSync(store))

  ipcMain.handle('online-sync-status', () => getFilterSyncStatus(store))

  ipcMain.handle('filter-reset-availability', (): { canReset: boolean } => {
    const filterPath = getProfileBackedSetting(store, 'filterPath') as string
    if (!filterPath || !basename(filterPath, '.filter').endsWith('-local')) return { canReset: false }
    return { canReset: getBaselineByLocalPath(filterPath) !== null }
  })

  handleFilterEdit('reset-filter-to-online', async (): Promise<{ ok: boolean; error?: string }> => {
    const filterPath = getProfileBackedSetting(store, 'filterPath') as string
    if (!filterPath) return { ok: false, error: 'No filter configured' }
    const localFileName = basename(filterPath, '.filter')
    if (!localFileName.endsWith('-local')) return { ok: false, error: 'Active filter is not an imported online filter' }
    const baseline = getBaselineByLocalPath(filterPath)
    if (!baseline) return { ok: false, error: 'No baseline found for this filter' }
    try {
      // Reversible checkpoint of the pre-reset (edited) file.
      saveVersion(filterPath, true, 'Before reset')
      // Overwrite with the clean baseline, keeping the -local #name header.
      writeFileSync(filterPath, applyLocalNameHeader(baseline.content, localFileName), 'utf-8')
      // Discard recorded edits so a later sync does not re-apply them.
      clearIntents()
      loadFilter(filterPath, 'Filter Reset')
      await switchFilterInGame(localFileName, localFileName)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  ipcMain.handle(
    'quick-update-filter',
    async (): Promise<{
      ok: boolean
      error?: string
      stats?: {
        unchanged: number
        upstreamOnly: number
        userOnly: number
        bothChanged: number
        added: number
        removed: number
        skippedForValidity?: number
      }
      conflicts?: Array<{ description: string; actionType: string }>
      /** Recorded edits that could not be re-applied to the new upstream content.
       *  Surfaced to the user -- a silently dropped removal would look like the
       *  item coming back on its own. */
      unresolved?: string[]
    }> => {
      const result = await finishFilterSync(store, applyUpstream)
      if (!result.ok) return result
      if (!result.merged) return { ok: true }
      const { reapplied, skippedForValidity, unresolved } = result.merged
      return {
        ok: true,
        // The renderer still expects the old three-way merge stats.
        stats: {
          unchanged: 0,
          upstreamOnly: 0,
          userOnly: reapplied,
          bothChanged: 0,
          added: 0,
          removed: 0,
          skippedForValidity,
        },
        unresolved,
      }
    },
  )

  ipcMain.handle(
    'merge-online-filter',
    (
      _event,
      _onlineFilterName: string,
      onlinePath: string,
      localPath: string,
    ): {
      ok: boolean
      error?: string
      conflicts?: Array<{ description: string; intentIndex: number; options: Array<{ label: string; action: string }> }>
      stats?: { applied: number; skipped: number; conflicts: number; skippedForValidity?: number }
      unresolved?: string[]
    } => {
      try {
        const upstreamContent = readFileSync(onlinePath, 'utf-8')
        // Preserve the local copy's "-local" #name header (matching import).
        const localContent = applyLocalNameHeader(upstreamContent, basename(localPath, '.filter'))
        const intentLog = getIntents()
        const previous = readLocal(localPath)

        if (intentLog.intents.length === 0) {
          // No intents - overwrite with upstream
          writeFileSync(localPath, localContent, 'utf-8')
          const unresolved = restoreStackTiers(previous, localPath)
          const currentPath = getProfileBackedSetting(store, 'filterPath')
          if (currentPath === localPath) loadFilter(localPath, 'Online Filter Updated')
          return { ok: true, stats: { applied: 0, skipped: 0, conflicts: 0 }, unresolved }
        }

        const result = replayIntents(localContent, localPath, intentLog, { forceApply: true })

        // Only block on actionable conflicts (ones with resolution options)
        // Orphaned intents (tier removed, basetype removed) are auto-skipped
        const actionableConflicts = result.conflicts.filter((c) => c.options.length > 0)
        if (actionableConflicts.length > 0) {
          return {
            ok: false,
            conflicts: actionableConflicts.map((c, idx) => ({
              description: c.description,
              intentIndex: idx,
              options: c.options,
            })),
            stats: result.stats,
          }
        }

        // No actionable conflicts - serialize and write
        const { fallbackBlocks } = writeFilterSelective(result.filter, result.modifiedBlocks, result.removedBlocks)
        if (fallbackBlocks.length > 0 && process.env.SCALPEL_DEBUG_LOG) {
          console.warn(
            '[online-sync] merge dropped edits to keep filter valid:',
            fallbackBlocks.map((i) => result.filter.blocks[i].tierTag ?? `block ${i}`),
          )
        }

        const dropped = restoreStackTiers(previous, localPath)
        saveVersion(localPath, false, 'Online Filter Merged')

        const currentPath = getProfileBackedSetting(store, 'filterPath')
        if (currentPath === localPath) loadFilter(localPath, 'Online Filter Merged')

        // Removal conflicts carry `options: []`, so they never entered
        // `actionableConflicts` above and never block the merge -- they are
        // reported here instead, matching the quick-update path.
        return {
          ok: true,
          stats: { ...result.stats, skippedForValidity: fallbackBlocks.length },
          unresolved: [...result.conflicts.map((c) => c.description), ...dropped],
        }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )
}
