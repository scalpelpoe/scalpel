import {
  buildQueryUrl,
  buildTradeUrl,
  type Game,
  parseTradeLocation,
  type TradeLocation,
  type TradeType,
} from './location'
import type { SiteSelectors } from './selectors'
import { isQuerySlug } from './slug'

export interface OpenTarget {
  game: Game
  type: TradeType
  slug: string
  query: unknown | null
  league: string | null
}

/** The window surface openTrade needs; a real Window satisfies it. */
export interface NavWindow {
  location: Pick<Location, 'href' | 'origin' | 'assign' | 'replace'>
  sessionStorage: Storage
  document: Document
}

interface PendingOpen {
  slug: string
  query: unknown
  at: number
}

export const OPEN_PENDING_KEY = 'scalpel-trade:pending-open'
/** A record older than this belongs to some earlier navigation, not this page load. */
export const OPEN_PENDING_TTL_MS = 60_000
const UNKNOWN_WAIT_MS = 10_000

type Base = Omit<TradeLocation, 'slug' | 'live' | 'league' | 'type'>

const DEFAULT_BASE: Record<Game, Base> = {
  poe1: { game: 'poe1', origin: 'https://www.pathofexile.com', basePath: '/trade', realm: null },
  poe2: { game: 'poe2', origin: 'https://pathofexile2.com', basePath: '/trade', realm: 'poe2' },
}

/** Where each game's trade site starts, for links outside a trade page (the popup). */
export const TRADE_SITE_URL: Record<Game, string> = {
  poe1: `${DEFAULT_BASE.poe1.origin}${DEFAULT_BASE.poe1.basePath}`,
  poe2: `${DEFAULT_BASE.poe2.origin}${DEFAULT_BASE.poe2.basePath}`,
}

/** Same game: stay on the site and realm the user is on (incl. /trade2). Other game: its default site. */
function baseFor(current: TradeLocation | null, game: Game): Base {
  if (current && current.game === game) {
    const { origin, basePath, realm } = current
    // A page without a league has no realm in its address either, but a search link always needs PoE2's.
    return { game, origin, basePath, realm: realm ?? DEFAULT_BASE[game].realm }
  }
  return DEFAULT_BASE[game]
}

function targetLocation(current: TradeLocation | null, t: OpenTarget, currentLeague: string) {
  return { ...baseFor(current, t.game), type: t.type, league: t.league ?? currentLeague }
}

const liveSuffix = (t: { type: TradeType }, live?: boolean) => (live && t.type === 'search' ? '/live' : '')

/** The slug URL for a saved trade. Synchronous, so it can be an <a href>. */
export function tradeUrlFor(
  current: TradeLocation | null,
  t: OpenTarget,
  currentLeague: string,
  opts: { live?: boolean } = {},
): string {
  return buildTradeUrl(targetLocation(current, t, currentLeague), t.slug) + liveSuffix(t, opts.live)
}

/**
 * Opens a saved trade in this tab. A gzip slug carries its own query and always works.
 * A legacy short id (Better Trading era) may be dead; when we hold its query we record it
 * so recoverDeadSlug can swap in an equivalent query slug on the next page load.
 */
export async function openTrade(
  win: NavWindow,
  t: OpenTarget,
  currentLeague: string,
  opts: { live?: boolean; now?: () => number } = {},
): Promise<void> {
  const current = parseTradeLocation(win.location.href)
  const target = targetLocation(current, t, currentLeague)
  const url = buildTradeUrl(target, t.slug) + liveSuffix(t, opts.live)
  if (t.query != null && !isQuerySlug(t.slug)) {
    if (target.origin !== win.location.origin) {
      // Session storage is per origin; the record would not reach the next page. Skip the gamble.
      win.location.assign((await buildQueryUrl(target, t.query)) + liveSuffix(t, opts.live))
      return
    }
    const rec: PendingOpen = { slug: t.slug, query: t.query, at: (opts.now ?? Date.now)() }
    try {
      win.sessionStorage.setItem(OPEN_PENDING_KEY, JSON.stringify(rec))
    } catch {
      // storage full or blocked: open the slug anyway
    }
  }
  win.location.assign(url)
}

function takePending(win: NavWindow): PendingOpen | null {
  try {
    const raw = win.sessionStorage.getItem(OPEN_PENDING_KEY)
    if (raw === null) return null
    win.sessionStorage.removeItem(OPEN_PENDING_KEY)
    const v = JSON.parse(raw) as Partial<PendingOpen> | null
    if (!v || typeof v.slug !== 'string' || typeof v.at !== 'number') return null
    return { slug: v.slug, query: v.query ?? null, at: v.at }
  } catch {
    return null
  }
}

export function waitFor(doc: Document, selector: string, timeoutMs: number): Promise<Element | null> {
  const found = doc.querySelector(selector)
  if (found) return Promise.resolve(found)
  return new Promise((resolve) => {
    const root = doc.documentElement
    const mo = new MutationObserver(() => {
      const el = doc.querySelector(selector)
      if (el) finish(el)
    })
    const timer = setTimeout(() => finish(null), timeoutMs)
    function finish(el: Element | null) {
      clearTimeout(timer)
      mo.disconnect()
      resolve(el)
    }
    if (root) mo.observe(root, { childList: true, subtree: true })
  })
}

/**
 * Run once per page load. When a legacy slug shows the site's "search is no longer valid" state,
 * replace the URL with a query slug: the query openTrade recorded, else the one `findQuery` gives
 * (from the bookmark that holds the slug). A slug that still works, or one we know nothing about,
 * is left alone.
 */
export async function recoverDeadSlug(
  win: NavWindow,
  sel: SiteSelectors,
  opts: {
    now?: () => number
    timeoutMs?: number
    findQuery?: (loc: TradeLocation) => Promise<unknown | null>
  } = {},
): Promise<'redirected' | 'none'> {
  const rec = takePending(win)
  const loc = parseTradeLocation(win.location.href)
  if (!loc?.slug || isQuerySlug(loc.slug)) return 'none'
  const age = rec ? (opts.now ?? Date.now)() - rec.at : -1
  const recorded = rec && rec.slug === loc.slug && age >= 0 && age <= OPEN_PENDING_TTL_MS ? rec.query : null
  const findQuery = loc.type === 'search' ? opts.findQuery : undefined
  if (recorded == null && !findQuery) return 'none'

  const shown = await waitFor(win.document, sel.unknownSearch, opts.timeoutMs ?? UNKNOWN_WAIT_MS)
  // The error toast is generic; results on screen mean the slug worked after all.
  if (!shown || win.document.querySelector(sel.resultRow)) return 'none'
  const query = recorded ?? (await findQuery?.(loc))
  if (query == null) return 'none'
  const url = (await buildQueryUrl(loc, query)) + liveSuffix(loc, loc.live)
  // The site is a single-page app: the user may have moved on while we worked.
  if (parseTradeLocation(win.location.href)?.slug !== loc.slug) return 'none'
  win.location.replace(url)
  return 'redirected'
}
