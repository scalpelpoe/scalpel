const POLL_MS = 500

/**
 * Calls `onChange(url)` when the page URL changes (deduped). Patches pushState/replaceState and
 * listens to popstate. A content script runs in an isolated world, where the page's own
 * history calls bypass our patch, so a cheap href poll backs it up (the tap's route messages are
 * the primary feed). `onTick` runs on every poll tick.
 */
export function watchRoute(win: Window, onChange: (url: string) => void, onTick?: () => void): () => void {
  const h = win.history
  const origPush = h.pushState
  const origReplace = h.replaceState
  let last = win.location.href
  const check = () => {
    const url = win.location.href
    if (url === last) return
    last = url
    onChange(url)
  }
  const push: History['pushState'] = function (this: History, ...args) {
    const r = origPush.apply(this, args)
    check()
    return r
  }
  const replace: History['replaceState'] = function (this: History, ...args) {
    const r = origReplace.apply(this, args)
    check()
    return r
  }
  h.pushState = push
  h.replaceState = replace
  win.addEventListener('popstate', check)
  win.addEventListener('hashchange', check)
  const timer = setInterval(() => {
    try {
      check()
      onTick?.()
    } catch {
      // a failing callback must not kill the poll
    }
  }, POLL_MS)
  return () => {
    clearInterval(timer)
    win.removeEventListener('popstate', check)
    win.removeEventListener('hashchange', check)
    if (h.pushState === push) h.pushState = origPush
    if (h.replaceState === replace) h.replaceState = origReplace
  }
}
