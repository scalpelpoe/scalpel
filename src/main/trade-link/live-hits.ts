import type { LiveCardEvent, LiveHit, LiveHitsState } from '@shared/contracts/trade-link'
import type { LinkGame, LiveBatch } from '@shared/trade-link/protocol'

export interface LiveHitsDeps {
  now?: () => number
  /** The game is in front, so a card may show. */
  gameActive(): boolean
  currentGame(): LinkGame
  loggedIn(): boolean
  onState(s: LiveHitsState): void
  onCards(e: LiveCardEvent): void
}

export interface LiveHits {
  /** False when nothing in the batch was new, or it is for the other game. */
  add(b: LiveBatch): boolean
  /** Any remembered hit, so a card's click still works after its hit left the list. */
  get(key: string): LiveHit | undefined
  markSeen(): void
  /** Call when the trade login changed: the hits say whether their action can work. */
  refreshLogin(): void
  state(): LiveHitsState
  clear(): void
}

/** How many hits the list shows. */
const MAX_HITS = 20
/** How many hits are remembered past that, so an old one isn't announced again. */
const MAX_REMEMBERED = 500
/** How long the focus may take between the game and one of our windows. Nobody has it for a moment. */
const FOCUS_MOVE_MS = 200

/** The live-search hits of this session. Nothing here talks to the trade site. */
export function createLiveHits(deps: LiveHitsDeps): LiveHits {
  const now = deps.now ?? Date.now
  /** By key, oldest first. The list is the newest MAX_HITS of these. */
  const remembered = new Map<string, LiveHit>()
  let unseen = 0

  function state(): LiveHitsState {
    return { hits: [...remembered.values()].slice(-MAX_HITS).reverse(), unseen }
  }

  function add(b: LiveBatch): boolean {
    if (b.game !== deps.currentGame()) return false
    const shared = {
      game: b.game,
      league: b.league,
      slug: b.slug,
      receivedAt: now(),
      loggedIn: deps.loggedIn(),
    }
    const fresh: LiveHit[] = []
    // A batch is newest first, the map oldest first.
    for (const l of [...b.listings].reverse()) {
      const key = `${b.game}:${l.id}`
      if (remembered.has(key)) continue
      const hit: LiveHit = { ...l, ...shared, key }
      remembered.set(key, hit)
      fresh.unshift(hit)
    }
    if (fresh.length === 0) return false
    for (const oldest of remembered.keys()) {
      if (remembered.size <= MAX_REMEMBERED) break
      remembered.delete(oldest)
    }
    unseen = Math.min(unseen + fresh.length, MAX_HITS, remembered.size)
    deps.onState(state())
    if (deps.gameActive()) deps.onCards({ hits: fresh, more: b.more })
    else {
      setTimeout(() => {
        // As they are now: the login may be known by then, or the hits cleared.
        const hits = fresh.flatMap((h) => remembered.get(h.key) ?? [])
        if (hits.length > 0 && deps.gameActive()) deps.onCards({ hits, more: b.more })
      }, FOCUS_MOVE_MS)
    }
    return true
  }

  function refreshLogin(): void {
    const loggedIn = deps.loggedIn()
    let changed = false
    for (const [key, hit] of remembered) {
      if (hit.loggedIn === loggedIn) continue
      remembered.set(key, { ...hit, loggedIn })
      changed = true
    }
    if (changed) deps.onState(state())
  }

  return {
    add,
    get: (key) => remembered.get(key),
    markSeen() {
      if (unseen === 0) return
      unseen = 0
      deps.onState(state())
    },
    refreshLogin,
    state,
    clear() {
      if (remembered.size === 0) return
      remembered.clear()
      unseen = 0
      deps.onState(state())
    },
  }
}
