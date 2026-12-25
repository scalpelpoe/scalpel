import { app } from 'electron'

/** On some Windows GPU drivers, GPU rasterization makes the transparent overlay
 *  paint opaque black over the focused game (#49). Rastering on the CPU avoids it
 *  and keeps GPU compositing, which the overlay needs to draw at all.
 *  Must run before the app is ready. */
export function applyGpuWorkaround(enabled: boolean | undefined): void {
  if (process.platform !== 'win32' || !enabled) return
  app.commandLine.appendSwitch('disable-gpu-rasterization')
}
