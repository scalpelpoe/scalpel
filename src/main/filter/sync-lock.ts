import { ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { getCurrentFilter } from '../filter-state'

let lockedPath: string | null = null

/** Lock edits to a filter while its online version is the one active in game:
 *  the edit's reload would reload the online filter and the change wouldn't show. */
export function setSyncLock(filterPath: string | null): void {
  lockedPath = filterPath
}

/** The error to return for an edit, or null when edits are allowed. */
export function syncLockError(): string | null {
  if (!lockedPath || getCurrentFilter()?.path !== lockedPath) return null
  return 'Finish the filter sync first.'
}

/** `ipcMain.handle` for channels that rewrite the active filter. */
export function handleFilterEdit<Args extends unknown[]>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: Args) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    const error = syncLockError()
    return error ? { ok: false, error } : handler(event, ...(args as Args))
  })
}
