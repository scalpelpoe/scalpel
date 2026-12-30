/**
 * After an update of the extension Firefox runs the page script again in open tabs, next to the old copy.
 * Stops the copy that left its stop function on `window` under `key`, and returns the function that leaves
 * this copy's there. The page can put anything under the key.
 */
export function takeOver(win: Window, key: string) {
  const slot = win as unknown as Record<string, unknown>
  try {
    const earlier = slot[key]
    if (typeof earlier === 'function') earlier()
  } catch {
    // not ours, or it can't be stopped
  }
  /** Returns the stop function to hand on. */
  return (stop: () => void): (() => void) => {
    const release = () => {
      stop()
      try {
        if (slot[key] === release) delete slot[key]
      } catch {
        // the page has locked the key
      }
    }
    try {
      slot[key] = release
    } catch {
      // the page has locked the key: only a later copy would miss it
    }
    return release
  }
}
