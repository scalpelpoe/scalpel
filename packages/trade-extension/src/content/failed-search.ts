import { t } from '../messages'
import { parseTradeLocation } from '../site/location'
import { waitFor } from '../site/open'
import type { SiteSelectors } from '../site/selectors'
import type { SearchLookup } from '../tap/lookup'

/** A slow page still has to load its stats and items before the site shows its error. */
const TOAST_WAIT_MS = 30_000
const NOTE_CLASS = 'st-failed-search'
/** Answers that say nothing about the search itself: no connection, signed out, too many requests. */
const RETRYABLE = new Set([0, 401, 429])

const waitText = (seconds: number) =>
  seconds >= 120 ? `${Math.ceil(seconds / 60)} minutes` : seconds === 1 ? '1 second' : `${seconds} seconds`

/** Why the search didn't load, null when the lookup itself worked. */
export function failedSearchReason(l: SearchLookup | null): string | null {
  if (l === null) return t('search_failed_not_sent')
  if (l.status >= 200 && l.status < 300) return null
  const answer = l.message ? `${l.status}: ${l.message}` : String(l.status)
  if (l.status === 0) return t('search_failed_no_answer')
  if (l.status === 429)
    return l.retryAfter
      ? t('search_failed_wait_time', { wait: waitText(l.retryAfter), answer })
      : t('search_failed_wait', { answer })
  if (l.status === 401) return t('search_failed_signed_out', { answer })
  return t('search_failed_other', { answer })
}

/**
 * The site says "The search is no longer valid" whatever went wrong, a rate limit or an ended sign-in included.
 * When it does, this adds the real reason under it, and a link back to the search when trying again can help.
 * Only for a page that opened with a search in its address.
 */
export async function explainFailedSearch(
  win: Pick<Window, 'document'>,
  sel: Pick<SiteSelectors, 'unknownSearch' | 'resultRow'>,
  openedAt: string,
  ask: () => Promise<SearchLookup | null | undefined>,
  timeoutMs = TOAST_WAIT_MS,
): Promise<void> {
  const opened = parseTradeLocation(openedAt)
  if (!opened?.slug) return
  const toast = await waitFor(win.document, sel.unknownSearch, timeoutMs)
  // The toast is generic; results on screen mean the search loaded.
  if (!toast || win.document.querySelector(sel.resultRow)) return
  const lookup = await ask()
  // Only the PoE2 site is known to look every search up. The older pages may not, so no lookup says nothing there.
  if (lookup === undefined || (lookup === null && new URL(opened.origin).hostname !== 'pathofexile2.com')) return
  const reason = failedSearchReason(lookup)
  if (!reason || !toast.isConnected || toast.querySelector(`.${NOTE_CLASS}`)) return
  const doc = win.document
  const note = doc.createElement('div')
  note.className = NOTE_CLASS
  note.style.marginTop = '6px'
  const text = doc.createElement('div')
  const say = (s: string) => {
    text.textContent = `Scalpel Trade: ${s}`
  }
  say(reason)
  note.append(text)
  toast.append(note)

  // The site has already replaced the address with an empty search, so a reload can't bring this one back.
  const retry = doc.createElement('a')
  retry.href = openedAt
  retry.textContent = t('search_failed_retry')
  retry.style.cssText = 'color: inherit; font-weight: bold; text-decoration: underline'
  // A click on the message itself closes it.
  retry.addEventListener('click', (e) => e.stopPropagation())

  const wait = lookup?.status === 429 ? lookup.retryAfter : null
  if (!wait) {
    if (!lookup || RETRYABLE.has(lookup.status) || lookup.status >= 500) note.append(retry)
    return
  }
  // A request sent during the wait can make it longer, so the link comes when the wait is over.
  // Counted from the clock: the browser slows timers down in a background tab.
  const readyAt = Date.now() + wait * 1000
  const timer = setInterval(() => {
    const left = Math.ceil((readyAt - Date.now()) / 1000)
    if (!note.isConnected) clearInterval(timer)
    else if (left > 0) say(failedSearchReason({ ...lookup!, retryAfter: left })!)
    else {
      clearInterval(timer)
      say(t('search_failed_ready'))
      note.append(retry)
    }
  }, 1000)
}
