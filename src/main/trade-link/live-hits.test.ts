import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveCardEvent, LiveHitsState } from '@shared/contracts/trade-link'
import type { LinkGame, LiveBatch, LiveListing } from '@shared/trade-link/protocol'
import { createLiveHits } from './live-hits'

function listing(id: string): LiveListing {
  return {
    id,
    name: 'Doom Stride',
    baseType: 'Silk Slippers',
    rarity: 'Rare',
    art: null,
    ilvl: 82,
    corrupted: false,
    matched: [],
    price: { amount: 1, currency: 'divine' },
    seller: { account: 'Seller#1234', character: null },
    instant: true,
    indexed: null,
  }
}
/** Listings are given newest first, as they come over the link. */
function batch(ids: string[], over: Partial<LiveBatch> = {}): LiveBatch {
  return { game: 'poe2', league: 'Covens', slug: 'Ab12', listings: ids.map(listing), more: 0, ...over }
}
/** n ids, newest first: p9, p8, ... p0. */
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${n - 1 - i}`)

function setup() {
  const env = { active: true, game: 'poe2' as LinkGame, loggedIn: false }
  const states: LiveHitsState[] = []
  const cards: LiveCardEvent[] = []
  const live = createLiveHits({
    now: () => 1000,
    gameActive: () => env.active,
    currentGame: () => env.game,
    loggedIn: () => env.loggedIn,
    onState: (s) => states.push(s),
    onCards: (e) => cards.push(e),
  })
  return { env, states, cards, live, kept: () => live.state().hits.map((h) => h.id) }
}

describe('live hits', () => {
  it('adds hits newest first, keeps 20', () => {
    const t = setup()
    t.live.add(batch(ids('a', 10)))
    t.live.add(batch(ids('b', 10)))
    expect(t.kept()).toEqual([...ids('b', 10), ...ids('a', 10)])
    t.live.add(batch(ids('c', 3)))
    expect(t.kept()).toEqual([...ids('c', 3), ...ids('b', 10), ...ids('a', 10).slice(0, 7)])
    expect(t.states.at(-1)).toEqual(t.live.state())
  })

  it('dedupes by game and id across batches', () => {
    const t = setup()
    expect(t.live.add(batch(['x', 'x']))).toBe(true)
    expect(t.live.add(batch(['x'], { slug: 'Other', more: 5 }))).toBe(false)
    expect(t.kept()).toEqual(['x'])
    expect(t.states).toHaveLength(1)
    expect(t.cards).toHaveLength(1)
    t.env.game = 'poe1'
    expect(t.live.add(batch(['x'], { game: 'poe1' }))).toBe(true)
    expect(t.live.state().hits.map((h) => h.key)).toEqual(['poe1:x', 'poe2:x'])
  })

  it('a hit that fell off the list is still known, and does not come back', () => {
    const t = setup()
    t.live.add(batch(['old']))
    for (let i = 0; i < 49; i++) t.live.add(batch(ids(`n${i}-`, 10)))
    expect(t.kept()).not.toContain('old')
    expect(t.live.get('poe2:old')?.id).toBe('old')
    expect(t.live.add(batch(['old']))).toBe(false)
    // 500 newer ones later it is forgotten, so the memory stays bounded.
    t.live.add(batch(ids('last', 10)))
    expect(t.live.get('poe2:old')).toBeUndefined()
  })

  it("game in front: onCards gets every new hit of the batch and the batch's more", () => {
    const t = setup()
    t.live.add(batch(['p3', 'p7']))
    t.cards.length = 0
    t.live.add(batch(ids('p', 10), { more: 4 }))
    expect(t.cards).toHaveLength(1)
    expect(t.cards[0].hits.map((h) => h.id)).toEqual(['p9', 'p8', 'p6', 'p5', 'p4', 'p2', 'p1', 'p0'])
    expect(t.cards[0].more).toBe(4)
  })

  it('game not in front: no onCards, unseen grows', () => {
    const t = setup()
    t.env.active = false
    t.live.add(batch(['a', 'b']))
    expect(t.cards).toEqual([])
    expect(t.live.state().unseen).toBe(2)
  })

  describe('while the focus moves', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('from the game to one of our windows, a hit still gets its card', () => {
      const t = setup()
      t.env.active = false
      t.live.add(batch(['a'], { more: 2 }))
      t.env.active = true
      vi.runAllTimers()
      expect(t.cards.map((e) => [e.hits.map((h) => h.id), e.more])).toEqual([[['a'], 2]])
    })

    it('its card has the login found out meanwhile', () => {
      const t = setup()
      t.env.active = false
      t.env.loggedIn = false
      t.live.add(batch(['a']))
      t.env.loggedIn = true
      t.live.refreshLogin()
      t.env.active = true
      vi.runAllTimers()
      expect(t.cards[0].hits[0].loggedIn).toBe(true)
    })

    it('to another program, or with the hits cleared meanwhile, it gets none', () => {
      const t = setup()
      t.env.active = false
      t.live.add(batch(['a']))
      vi.runAllTimers()
      t.live.add(batch(['b']))
      t.live.clear()
      t.env.active = true
      vi.runAllTimers()
      expect(t.cards).toEqual([])
    })
  })

  it('a hit shown on a card counts as unseen too, never more than the list holds', () => {
    const t = setup()
    t.live.add(batch(['a']))
    expect(t.live.state().unseen).toBe(1)
    for (const p of ['b', 'c', 'd']) t.live.add(batch(ids(p, 10)))
    expect(t.live.state().unseen).toBe(20)
  })

  it('other game: dropped', () => {
    const t = setup()
    expect(t.live.add(batch(['a'], { game: 'poe1' }))).toBe(false)
    expect(t.live.state()).toEqual({ hits: [], unseen: 0 })
    expect(t.states).toEqual([])
    expect(t.cards).toEqual([])
  })

  it('markSeen zeroes unseen', () => {
    const t = setup()
    t.live.add(batch(['a', 'b']))
    t.live.markSeen()
    expect(t.states.at(-1)).toMatchObject({ unseen: 0 })
    expect(t.kept()).toEqual(['a', 'b'])
    t.live.markSeen()
    expect(t.states).toHaveLength(2)
  })

  it('loggedIn comes from deps at add time', () => {
    const t = setup()
    t.env.loggedIn = true
    t.live.add(batch(['a']))
    expect(t.live.get('poe2:a')).toEqual({
      ...listing('a'),
      key: 'poe2:a',
      game: 'poe2',
      league: 'Covens',
      slug: 'Ab12',
      receivedAt: 1000,
      loggedIn: true,
    })
  })

  it('refreshLogin updates the kept hits and reports it, but only when it changed', () => {
    const t = setup()
    t.live.refreshLogin()
    t.live.add(batch(['a', 'b']))
    const before = t.states.length
    t.live.refreshLogin()
    expect(t.states).toHaveLength(before)
    t.env.loggedIn = true
    t.live.refreshLogin()
    expect(t.states).toHaveLength(before + 1)
    expect(t.states.at(-1)?.hits.map((h) => [h.id, h.loggedIn])).toEqual([
      ['a', true],
      ['b', true],
    ])
    expect(t.live.get('poe2:a')?.loggedIn).toBe(true)
    // What was already sent out doesn't change underneath the receiver.
    expect(t.states[before - 1].hits[0].loggedIn).toBe(false)
  })

  it('clear empties everything and reports it once', () => {
    const t = setup()
    t.live.add(batch(['a']))
    t.live.clear()
    t.live.clear()
    expect(t.states).toHaveLength(2)
    expect(t.states.at(-1)).toEqual({ hits: [], unseen: 0 })
    expect(t.live.get('poe2:a')).toBeUndefined()
  })
})
