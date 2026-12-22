import { screen } from 'electron'

/** Tracker units per DIP on a display. The macOS tracker already reports DIP;
 *  Windows and X11 report physical pixels. */
export function trackerScale(display: { scaleFactor: number }, os: NodeJS.Platform = process.platform): number {
  return os === 'darwin' ? 1 : display.scaleFactor
}

/** A tracker position in Electron DIP. `screenToDipPoint` does not exist on macOS. */
export function trackerPointToDip(
  point: { x: number; y: number },
  os: NodeJS.Platform = process.platform,
): { x: number; y: number } {
  return os === 'darwin' ? point : screen.screenToDipPoint(point)
}
