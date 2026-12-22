import type { LiveHit } from '@shared/contracts/trade-link'

/** A live hit for tests and stories: an instant-buyout PoE1 rare. */
export function testHit(over: Partial<LiveHit> = {}): LiveHit {
  const id = over.id ?? 'hit-1'
  return {
    id,
    key: `poe1:${id}`,
    game: 'poe1',
    league: 'Standard',
    slug: 'abc123',
    receivedAt: 0,
    loggedIn: true,
    name: 'Dread Loop',
    baseType: 'Two-Stone Ring',
    rarity: 'Rare',
    art: null,
    ilvl: 84,
    corrupted: false,
    matched: [],
    price: { amount: 3, currency: 'divine' },
    seller: { account: 'Seller#1234', character: null },
    instant: true,
    indexed: null,
    ...over,
  }
}
