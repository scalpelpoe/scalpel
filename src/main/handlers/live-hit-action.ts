import type { LiveHit } from '@shared/contracts/trade-link'
import { m } from '@shared/paraglide/messages.js'
import { linkGame } from '@shared/trade-link/protocol'
import type { TradeActionResult } from '@shared/types'
import { getPoeVersion } from '../game-state'
import { fetchMoreListings, hasTradeLogin } from '../trade/trade'
import { runTradeAction } from './trade'

/** How long after an "in demand" answer the next click counts as the confirming one. */
const CONFIRM_MS = 60_000
/** The fetch can wait out a rate limit. Past this the click is too old to act on. */
const FETCH_MAX_MS = 15_000

const failed = (message: string): TradeActionResult => ({ status: 'failed', message })

/** Why this hit can't be acted on right now, or null. */
function blocked(hit: LiveHit): string | null {
  // The requests go to the current game's API, so another game's hit can't be acted on.
  if (hit.game !== linkGame(getPoeVersion())) return m.live_act_other_game()
  return hasTradeLogin() ? null : m.live_act_logged_out()
}

/** Null when the site still lists it, else what to tell the user. The fetch also brings the token the action needs. */
async function checkListed(hit: LiveHit): Promise<string | null> {
  try {
    const { listings } = await fetchMoreListings(hit.slug, [hit.id])
    // Also empty when the site answered with an error, so the message can't claim it is sold.
    return listings.some((l) => l.id === hit.id) ? null : m.live_act_not_returned()
  } catch (e) {
    if (e instanceof SyntaxError) return m.live_act_bad_answer()
    return e instanceof Error ? e.message : m.live_act_no_answer()
  }
}

/** Travel to Hideout or Whisper for a live hit. Only ever called for the user's click. */
export function createLiveHitAction(
  get: (key: string) => LiveHit | undefined,
): (key: unknown) => Promise<TradeActionResult> {
  /** A second click while one is on its way gets the same answer. */
  const running = new Map<string, Promise<TradeActionResult>>()
  /** When the site last answered "in demand", by key. */
  const inDemand = new Map<string, number>()
  /** Fetches still out. A retry after a slow one joins it, so it doesn't add a request to the queue. */
  const fetching = new Map<string, Promise<string | null>>()

  /** checkListed, but it gives up on a slow fetch. */
  async function checkListedInTime(hit: LiveHit): Promise<string | null> {
    let check = fetching.get(hit.key)
    if (!check) {
      check = checkListed(hit).finally(() => fetching.delete(hit.key))
      fetching.set(hit.key, check)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const tooLong = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(m.live_act_too_long()), FETCH_MAX_MS)
    })
    try {
      return await Promise.race([check, tooLong])
    } finally {
      clearTimeout(timer)
    }
  }

  async function run(hit: LiveHit): Promise<TradeActionResult> {
    const before = blocked(hit)
    if (before !== null) return failed(before)

    const askedAt = inDemand.get(hit.key)
    inDemand.delete(hit.key)
    // A new fetch brings a new token, and the site would ask for the confirming click all over again.
    const confirming = askedAt !== undefined && Date.now() - askedAt <= CONFIRM_MS
    if (!confirming) {
      // The game can switch and the login can drop while the fetch is out.
      const problem = (await checkListedInTime(hit)) ?? blocked(hit)
      if (problem !== null) return failed(problem)
    }
    const result = await runTradeAction(hit.slug, hit.id, hit.league, hit.instant ? 'direct' : 'whisper')
    if (result.status === 'in-demand') inDemand.set(hit.key, Date.now())
    return result
  }

  return (key) => {
    const hit = typeof key === 'string' ? get(key) : undefined
    if (!hit) return Promise.resolve(failed(m.live_act_unknown()))
    const pending = running.get(hit.key)
    if (pending) return pending
    const action = run(hit).finally(() => running.delete(hit.key))
    running.set(hit.key, action)
    return action
  }
}
