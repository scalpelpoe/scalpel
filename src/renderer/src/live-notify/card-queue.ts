import type { LiveCardEvent, LiveHit, LiveHitsState } from '@shared/contracts/trade-link'

/** How long a card shows. */
export const CARD_MS = 8000
const MAX_VISIBLE = 3
/** More than this only count into "+N more", so a burst doesn't trickle out for minutes. */
const MAX_CARDS = 10

interface Card {
  hit: LiveHit
  /** The event it came with. */
  batch: number
  /** When it closes. Null while it waits its turn, is under the pointer, or runs an action. */
  expiresAt: number | null
  /** What the user started on it. */
  action: 'none' | 'running' | 'done'
}

/** One place in the list. */
interface Place {
  key: string
  /** The height of the card the user dismissed here, null while the card is still up. */
  gap: number | null
}

export interface CardQueue {
  /** Newest first. */
  cards: Card[]
  /** The list as it was when the pointer came over it, null while the pointer is elsewhere.
   *  Until the pointer leaves, no card moves, joins or closes: a click must hit the card the user aimed at. */
  frozen: Place[] | null
  /** The card under the pointer. */
  hovered: string | null
  /** The results the browser left out, for each event that still has a card here. */
  batches: { id: number; more: number }[]
  /** Cards dropped by MAX_CARDS since the queue was last empty. */
  dropped: number
  nextBatch: number
}

export const EMPTY_QUEUE: CardQueue = {
  cards: [],
  frozen: null,
  hovered: null,
  batches: [],
  dropped: 0,
  nextBatch: 0,
}

/** Times come from performance.now(), which doesn't jump when the system clock is set. */
export type QueueChange =
  | { type: 'cards'; event: LiveCardEvent }
  | { type: 'state'; state: LiveHitsState }
  /** `height` is the card's, for the gap it leaves. */
  | { type: 'dismiss'; key: string; height: number }
  /** The pointer came over the list. */
  | { type: 'enter' }
  /** The pointer left the list. */
  | { type: 'leave' }
  | { type: 'hover'; key: string | null }
  | { type: 'action'; key: string; action: Card['action'] }
  | { type: 'tick' }

export function changeQueue(q: CardQueue, change: QueueChange & { now: number }): CardQueue {
  return settle(apply(q, change), change.now)
}

function apply(q: CardQueue, change: QueueChange): CardQueue {
  switch (change.type) {
    case 'cards': {
      const { hits, more } = change.event
      const keys = new Set(q.cards.map((c) => c.hit.key))
      const fresh = hits
        .filter((hit) => !keys.has(hit.key))
        .map((hit): Card => ({ hit, batch: q.nextBatch, expiresAt: null, action: 'none' }))
      return {
        ...q,
        cards: [...fresh, ...q.cards],
        batches: [...q.batches, { id: q.nextBatch, more }],
        nextBatch: q.nextBatch + 1,
      }
    }
    case 'state': {
      const [newest] = change.state.hits
      // The hits were cleared: nothing on a card would work any more.
      if (!newest) return { ...q, cards: [] }
      // The login is the same for every hit, and a card's own hit may have left the list.
      const { loggedIn } = newest
      return { ...q, cards: q.cards.map((c) => ({ ...c, hit: { ...c.hit, loggedIn } })) }
    }
    case 'dismiss': {
      const { key, height } = change
      return {
        ...q,
        cards: q.cards.filter((c) => c.hit.key !== key),
        frozen: q.frozen?.map((p) => (p.key === key ? { key, gap: height } : p)) ?? null,
        hovered: q.hovered === key ? null : q.hovered,
      }
    }
    case 'enter':
      return { ...q, frozen: q.frozen ?? visibleCards(q).map((c) => ({ key: c.hit.key, gap: null })) }
    case 'leave':
      return { ...q, frozen: null, hovered: null }
    case 'hover':
      return { ...q, hovered: change.key }
    case 'action':
      return {
        ...q,
        cards: q.cards.map((c) => (c.hit.key === change.key ? { ...c, action: change.action, expiresAt: null } : c)),
      }
    case 'tick':
      return q
  }
}

/** The newest 3. A card in use keeps its place, so newer ones can't push it away. */
function visibleCards(q: CardQueue): Card[] {
  if (q.frozen) {
    const keys = new Set(q.frozen.map((p) => p.key))
    return q.cards.filter((c) => keys.has(c.hit.key))
  }
  const inUse = (c: Card): boolean => c.action !== 'none'
  let free = MAX_VISIBLE - q.cards.filter(inUse).length
  return q.cards.filter((c) => inUse(c) || free-- > 0)
}

/** What to draw, from the top: a card's hit, or the height of the gap a dismissed one left. */
export function places(q: CardQueue): ({ key: string; hit: LiveHit } | { key: string; gap: number })[] {
  const up = visibleCards(q).map((c) => ({ key: c.hit.key, hit: c.hit }))
  if (!q.frozen) return up
  const byKey = new Map(up.map((p) => [p.key, p]))
  return q.frozen.flatMap(({ key, gap }) => (gap === null ? (byKey.get(key) ?? []) : { key, gap }))
}

export function moreCount(q: CardQueue): number {
  const waiting = q.cards.length - visibleCards(q).length
  return waiting + q.dropped + q.batches.reduce((sum, b) => sum + b.more, 0)
}

/** When the list next changes by itself, null when it doesn't. */
export function nextExpiry(q: CardQueue): number | null {
  if (q.frozen) return null
  const times = q.cards.flatMap((c) => (c.expiresAt === null ? [] : [c.expiresAt]))
  return times.length > 0 ? Math.min(...times) : null
}

/** Closes what ran out, then starts the 8 s of each card that now shows. */
function settle(q: CardQueue, now: number): CardQueue {
  const ranOut = (c: Card): boolean => c.expiresAt !== null && c.expiresAt <= now
  let cards = q.frozen ? q.cards : q.cards.filter((c) => !ranOut(c))
  if (cards.length === 0) return { ...EMPTY_QUEUE, nextBatch: q.nextBatch }

  let dropped = q.dropped
  const showing = new Set(visibleCards({ ...q, cards }))
  if (cards.length > MAX_CARDS) {
    const waiting = cards.filter((c) => !showing.has(c))
    const oldest = new Set(waiting.slice(MAX_CARDS - cards.length))
    cards = cards.filter((c) => !oldest.has(c))
    dropped += oldest.size
  }

  cards = cards.map((c) => {
    // Its time is up. It only stands here until the pointer leaves the list, even if the pointer crosses it.
    if (ranOut(c)) return c
    const runs = showing.has(c) && c.action !== 'running' && c.hit.key !== q.hovered
    return { ...c, expiresAt: runs ? (c.expiresAt ?? now + CARD_MS) : null }
  })
  const batches = q.batches.filter((b) => cards.some((c) => c.batch === b.id))
  return { ...q, cards, batches, dropped }
}
