/** Tracker units per DIP on a display. The macOS tracker already reports DIP;
 *  Windows and X11 report physical pixels. */
export function trackerScale(display: { scaleFactor: number }, os: NodeJS.Platform = process.platform): number {
  return os === 'darwin' ? 1 : display.scaleFactor
}
