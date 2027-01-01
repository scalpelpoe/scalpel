import type { TradeLocation } from '../site/location'

export interface HistoryEntry {
  id: string
  title: string
  /** The mods it asked for, by name. Absent when it had none, and on older entries. */
  mods?: string[]
  location: TradeLocation
  query: unknown | null
  createdAt: string
}

/** Page -> background: change the history. The background makes every change, so two tabs can't undo each other's. */
export type HistoryChange =
  | { type: 'historyLog'; entry: HistoryEntry }
  | { type: 'historyRemove'; ids: string[] }
  | { type: 'historyClear' }

/** Background -> page: whether the change is saved. */
export interface HistoryReply {
  error: string | null
}

/** Not the entry itself: `createHistoryLog` checks that. */
export function isHistoryChange(m: unknown): m is HistoryChange {
  if (typeof m !== 'object' || m === null) return false
  const r = m as Record<string, unknown>
  if (r.type === 'historyRemove') return Array.isArray(r.ids) && r.ids.every((id) => typeof id === 'string')
  return r.type === 'historyLog' || r.type === 'historyClear'
}
