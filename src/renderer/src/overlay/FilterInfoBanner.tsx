import { m } from '@shared/paraglide/messages.js'
import type { FilterSyncPhase } from '@shared/filter-sync'
import type { FilterSync } from './useFilterSync'

/** What the sync found, for the phases that wait on the user. */
const PHASE_TEXT: Partial<Record<FilterSyncPhase, () => string>> = {
  ready: m.filterbanner_update_ready,
  current: m.filterbanner_up_to_date,
  failed: m.filterbanner_download_failed,
  applied: m.filterbanner_not_switched_back,
}

const BUTTON = 'shrink-0 text-[11px] px-3 py-1 disabled:opacity-50'

export function FilterInfoBanner({
  filterPath,
  filterSync,
}: {
  filterPath: string
  filterSync: FilterSync
}): JSX.Element {
  const { status, message, busy, recheck, sync, finish } = filterSync
  const activeFile = filterPath.replace(/^.*[\\/]/, '').replace(/\.filter$/i, '')
  const isOnlineFilter = activeFile.endsWith('-local')
  const displayName = isOnlineFilter ? activeFile.slice(0, -'-local'.length) : activeFile

  const phase = status?.phase ?? 'idle'
  const phaseText = PHASE_TEXT[phase]
  const highlight = phaseText?.() ?? (phase === 'idle' && status?.updateAvailable && m.filterbanner_update_available())

  const action = (): JSX.Element | null => {
    if (!isOnlineFilter || !status) return null
    if (phaseText) {
      const applies = phase === 'ready'
      return (
        <button
          onClick={() => void finish()}
          disabled={busy}
          className={`primary font-semibold ${BUTTON} ${applies && !busy ? 'animate-pulse motion-reduce:animate-none' : ''}`}
        >
          {applies ? (busy ? m.common_updating() : m.filterbanner_apply_update()) : m.filterbanner_switch_back()}
        </button>
      )
    }
    if (!status.hasOnlineSource) {
      return (
        <button
          onClick={recheck}
          className={`${BUTTON} text-text-dim`}
          title="Re-check after loading the filter in-game"
        >
          {m.filterbanner_load_online_to_sync({ name: displayName })}
        </button>
      )
    }
    if (busy || phase === 'syncing') {
      return (
        <button disabled className={BUTTON}>
          {m.common_checking()}
        </button>
      )
    }
    if (message) return null
    return status.updateAvailable ? (
      <button onClick={() => void sync()} className={`primary font-semibold ${BUTTON}`}>
        {m.filterbanner_sync()}
      </button>
    ) : (
      <button onClick={() => void sync()} className={BUTTON}>
        {m.filterbanner_check_for_updates()}
      </button>
    )
  }

  return (
    <div className="px-3.5 py-2 border-b border-border text-[11px] bg-bg-solid">
      <div className="flex items-center justify-between gap-2">
        <span className="text-text-dim truncate">
          {highlight ? (
            <span className="text-accent font-semibold">{highlight}</span>
          ) : (
            <strong className="text-text">{displayName}</strong>
          )}
        </span>
        {message && <span className="text-accent font-semibold shrink-0">{message}</span>}
        {action()}
      </div>
      {phaseText && <p className="m-0 mt-1 text-[10px] text-text-dim">{m.filterbanner_edits_paused()}</p>}
    </div>
  )
}
