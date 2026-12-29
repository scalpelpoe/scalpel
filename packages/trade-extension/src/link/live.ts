import { LIVE_LIMITS, type LinkGame, type LiveListing } from '@shared/trade-link/protocol'
import { normalizeModText, searchedStatIds } from '../enhancers/highlight-stats'
import type { Listing } from '../listings/types'
import { apiGame, parseTradeLocation, sameSearch, type TradeLocation } from '../site/location'
import { parseLivePath } from '../tap/messages'

/** Page -> background, over the port: new results of the live search on this page. */
export interface PageLiveMessage {
  type: 'live'
  game: LinkGame
  league: string
  slug: string
  listings: LiveListing[]
}

/** Longest list of ids to remember, newest kept. */
const MAX_IDS = 2000

/**
 * Picks each field by hand: nothing else of a listing may leave the page.
 * `labels` find the matched lines by their text when the searched stats aren't known.
 */
export function toLiveListing(l: Listing, searched: Set<string> | null, labels: RegExp[] = []): LiveListing {
  const { item, seller, price } = l
  return {
    id: l.id,
    name: item.name,
    baseType: item.baseType || item.typeLine,
    rarity: item.rarity ?? '',
    art: l.icon,
    ilvl: item.ilvl,
    corrupted: item.corrupted === true,
    matched: item.mods
      .filter((m) =>
        searched ? m.statIds.some((id) => searched.has(id)) : labels.some((re) => re.test(normalizeModText(m.text))),
      )
      .slice(0, LIVE_LIMITS.matched)
      .map(({ text, kind }) => ({ text, kind })),
    price: price && { amount: price.amount, currency: price.currency },
    seller: { account: seller.account, character: seller.character },
    instant: l.instant,
    indexed: l.indexed,
  }
}

function remember(ids: Set<string>, id: string): void {
  ids.add(id)
  if (ids.size > MAX_IDS) for (const oldest of ids) return void ids.delete(oldest)
}

/** Tells new live-search listings apart from search results, and reports each one once per page. */
export function createLiveReporter(deps: {
  getUrl(): string
  /** The query of the search at this slug, or null when it isn't known. */
  getSearch(slug: string): unknown | null
  /** The filter labels on the page, for when no query is known. */
  getLabels(game: LinkGame): RegExp[]
  /** Asks for a live socket that is already open; `onLiveSocket` gets the answer. */
  askSocket(): void
  /** Resolves once the settings have loaded: the mute list isn't known before that. */
  ready: Promise<unknown>
  isMuted(slug: string): boolean
  /** New listings for the Scalpel app, unless the search is muted. */
  send(m: PageLiveMessage): void
  /** The same for the sidebar's list, muted or not: the mute is about the app. */
  found(m: PageLiveMessage): void
}): {
  /** A tapped search, with the ids of its results. */
  onSearch(resultIds: string[]): void
  /** A live socket is open: its address, and its search's results and request, if known. May be told twice. */
  onLiveSocket(url: string, resultIds: string[], request: object | null): void
  onRoute(): void
  /** Listings just stored from a fetch. */
  onPut(listings: Listing[]): void
} {
  let at = parseTradeLocation(deps.getUrl())
  /**
   * The last live socket seen. A page has one at most, so on a live address it is that search's. Its id says
   * nothing about the address: the server makes the id, the site encodes the address, and the two differ.
   */
  let socket: { game: LinkGame; id: string; query: unknown } | null = null
  const hasSocket = (loc: TradeLocation | null) => loc !== null && socket?.game === loc.game
  /** On the page before the live socket opened: this search's results. */
  let known = new Set<string>()
  const reported = new Set<string>()

  /** Reads the address. Leaving a live search forgets its socket: the site should close it. */
  const locate = () => {
    const was = at
    at = parseTradeLocation(deps.getUrl())
    if (was?.live && !(at?.live && sameSearch(was, at))) socket = null
    return at
  }

  return {
    onSearch(resultIds) {
      known = new Set(resultIds)
    },
    onLiveSocket(url, resultIds, request) {
      const path = parseLivePath(url)
      if (!path) return
      const loc = locate()
      const game = apiGame(path.trade2, loc)
      const before = socket?.game === game && socket.id === path.slug ? socket.query : null
      socket = { game, id: path.slug, query: (request as { query?: unknown } | null)?.query ?? before }
      for (const id of resultIds) remember(known, id)
    },
    onRoute() {
      const loc = locate()
      // Its socket may have opened before the address changed, and it won't open again.
      if (loc?.live && !hasSocket(loc)) deps.askSocket()
    },
    onPut(listings) {
      const loc = locate()
      if (!hasSocket(loc)) {
        for (const l of listings) remember(known, l.id)
        return
      }
      if (!loc?.live || !loc.slug) return
      const fresh = listings.filter((l) => {
        if (known.has(l.id) || reported.has(l.id)) return false
        remember(reported, l.id)
        return true
      })
      if (fresh.length === 0) return
      const { game, league, slug } = loc
      const searched = searchedStatIds(deps.getSearch(slug) ?? socket?.query)
      const labels = searched ? [] : deps.getLabels(game)
      const message: PageLiveMessage = {
        type: 'live',
        game,
        league,
        slug,
        listings: fresh.map((l) => toLiveListing(l, searched, labels)),
      }
      deps.found(message)
      void deps.ready.then(() => {
        if (!deps.isMuted(slug)) deps.send(message)
      })
    },
  }
}
