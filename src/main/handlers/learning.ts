import type { OverrideScopeKind, OverrideTarget } from '@shared/price-check-overrides'
import { NO_OVERRIDES } from '@shared/price-check-overrides'
import { ipcMain } from 'electron'
import {
  adoptLearned,
  clearOverride,
  forgetLearned,
  forgetLearnedEntries,
  getOverrides,
  listOverrides,
  recordSession,
  removeOverrides,
  resetLearning,
  setOverride,
  updateOverride,
} from '../learning'
import { OVERRIDE_SCOPE_KINDS, parseOverride } from '../learning/price-check-overrides'
import { ensureStatsLoaded, getStatsFetched } from '../trade/stat-matcher/stats-cache'

/** How long the settings list waits for the stat catalog it takes names from. */
const NAMES_WAIT_MS = 2000

function isScopeKind(scope: unknown): scope is OverrideScopeKind {
  return OVERRIDE_SCOPE_KINDS.some((k) => k === scope)
}

function parseTarget(raw: unknown): OverrideTarget | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { id, option } = raw as Record<string, unknown>
  if (typeof id !== 'string') return null
  if (option === undefined) return { id }
  return typeof option === 'string' || typeof option === 'number' ? { id, option } : null
}

function isLearned(raw: unknown): boolean {
  return typeof raw === 'object' && raw !== null && (raw as { learned?: unknown }).learned === true
}

export function register(): void {
  ipcMain.on('record-pref-observation', (_e, sessionId: unknown, chips: unknown) => {
    if (typeof sessionId !== 'number' || !Array.isArray(chips)) return
    recordSession(sessionId, chips as Array<{ id: string; type: string; enabled: boolean; base?: boolean }>)
  })

  ipcMain.handle('get-price-check-overrides', (_e, sessionId: unknown) =>
    typeof sessionId === 'number' ? getOverrides(sessionId) : NO_OVERRIDES,
  )

  ipcMain.handle(
    'set-price-check-override',
    (_e, sessionId: unknown, scope: unknown, target: unknown, enabled: unknown, text: unknown) => {
      if (typeof sessionId !== 'number') return NO_OVERRIDES
      const parsed = parseTarget(target)
      if (!isScopeKind(scope) || !parsed || typeof enabled !== 'boolean' || typeof text !== 'string') {
        return getOverrides(sessionId)
      }
      return setOverride(sessionId, scope, parsed, enabled, text)
    },
  )

  ipcMain.handle('clear-price-check-override', (_e, sessionId: unknown, scope: unknown, target: unknown) => {
    if (typeof sessionId !== 'number') return NO_OVERRIDES
    const parsed = parseTarget(target)
    if (!isScopeKind(scope) || !parsed) return getOverrides(sessionId)
    return clearOverride(sessionId, scope, parsed)
  })

  ipcMain.on('forget-learned-preference', (_e, sessionId: unknown, chipId: unknown) => {
    if (typeof sessionId !== 'number' || typeof chipId !== 'string') return
    forgetLearned(sessionId, chipId)
  })

  ipcMain.handle('list-price-check-overrides', async () => {
    // The catalog normally loads with the first price check, and settings can open before that.
    if (!getStatsFetched() && listOverrides().length > 0) {
      await Promise.race([ensureStatsLoaded(), new Promise((resolve) => setTimeout(resolve, NAMES_WAIT_MS))])
    }
    return listOverrides()
  })

  ipcMain.handle('update-price-check-override', (_e, raw: unknown) => {
    const entry = parseOverride(raw)
    if (!entry) return listOverrides()
    return isLearned(raw) ? adoptLearned(entry) : updateOverride(entry)
  })

  ipcMain.handle('remove-price-check-overrides', (_e, raw: unknown) => {
    const entries: unknown[] = Array.isArray(raw) ? raw : []
    const parse = (list: unknown[]) => list.flatMap((e) => parseOverride(e) ?? [])
    forgetLearnedEntries(parse(entries.filter(isLearned)))
    return removeOverrides(parse(entries.filter((e) => !isLearned(e))))
  })

  ipcMain.handle('reset-learning', (_e, scope: unknown) => {
    if (scope === 'all') {
      resetLearning('all')
      return
    }
    if (
      typeof scope === 'object' &&
      scope !== null &&
      typeof (scope as { rarity?: unknown }).rarity === 'string' &&
      typeof (scope as { itemClass?: unknown }).itemClass === 'string'
    ) {
      resetLearning(scope as { rarity: string; itemClass: string })
    }
  })
}
