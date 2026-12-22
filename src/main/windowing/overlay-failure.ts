import type { BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import { isOverlaySource, type RendererDiagnosticPayload } from '@shared/diagnostics'

/** A top-level React failure leaves the renderer alive but unable to process
 *  close requests. Treat it like a lost renderer, scoped to the sender's own
 *  window. Ordinary action errors and nested plugin errors are recoverable. */
export function onOverlayFailure(win: BrowserWindow, release: (win: BrowserWindow) => void): void {
  win.webContents.ipc.on(IPC_CHANNELS.DIAGNOSTICS.RENDERER_ERROR, (_event, payload: RendererDiagnosticPayload) => {
    if (payload?.kind === 'react-boundary' && isOverlaySource(payload.source) && !win.isDestroyed()) release(win)
  })
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit' && !win.isDestroyed()) release(win)
  })
}
