const MAX_RELOADS = 3

/** Reloads the extension's own frame so it introduces itself to Twitch again. The count lives in
 *  the URL hash, which survives a reload and starts fresh when Twitch opens a new frame. */
export function reloadExtension(target: Pick<Window, 'location' | 'history'> = window): void {
  const done = Number(/^#reload(\d+)$/.exec(target.location.hash)?.[1] ?? 0)
  if (done >= MAX_RELOADS) return
  target.history.replaceState(null, '', `#reload${done + 1}`)
  target.location.reload()
}
