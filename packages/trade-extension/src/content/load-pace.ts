/** The site's "Load More" button. It has one for each set of results that isn't fully loaded. */
const LOAD_MORE = '.load-more-btn'
/** From one batch of listings to the next. The site itself waits 0.4 s. */
export const LOAD_GAP_MS = 1000

/**
 * The site loads the next 10 listings on any scroll while its button is on screen or above it. One-line and grouped
 * listings are short, so the button stays there, and one scroll loads batch after batch: enough for a 429. The site
 * also keeps asking on every scroll after a 429. So the site doesn't get to see a scroll that would load listings too
 * soon. It gets one when the time is up. The button itself always works.
 */
export function startLoadPace(doc: Document): {
  /** The site got an answer to a request for listings. After a 429: the seconds it has to wait. */
  answered(wait: number | null): void
  stop(): void
} {
  const win = doc.defaultView as Window
  let until = 0
  let held = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const wouldLoad = () =>
    [...doc.querySelectorAll(LOAD_MORE)].some((b) => b.getBoundingClientRect().top < win.innerHeight)
  const onScroll = (e: Event) => {
    if (e.target !== doc || Date.now() >= until || !wouldLoad()) return
    e.stopImmediatePropagation()
    held = true
  }
  // On the window, so it runs before the site's own listener on the document.
  win.addEventListener('scroll', onScroll, { capture: true, passive: true })

  return {
    answered(wait) {
      const next = Date.now() + (wait === null ? LOAD_GAP_MS : wait * 1000)
      if (next <= until) return
      until = next
      clearTimeout(timer)
      // After a 429 the user scrolls again. A tab they left must not ask on its own.
      if (wait !== null) held = false
      else
        timer = setTimeout(() => {
          until = 0
          if (!held) return
          held = false
          doc.dispatchEvent(new Event('scroll'))
        }, LOAD_GAP_MS)
    },
    stop() {
      clearTimeout(timer)
      win.removeEventListener('scroll', onScroll, true)
    },
  }
}
