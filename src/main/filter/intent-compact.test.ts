import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => '') } }))

import { compactIntents } from './intent-recorder'
import type { Intent } from './intents'

const move = (value: string, fromTier: string, toTier: string, timestamp: number): Intent => ({
  type: 'move-basetype',
  target: { typePath: 'rings', tier: toTier },
  payload: { value, fromTier },
  timestamp,
})

const remove = (value: string, tier: string, timestamp: number): Intent => ({
  type: 'remove-basetype',
  target: { typePath: 'rings', tier },
  payload: { value },
  timestamp,
})

describe('compactIntents', () => {
  it('redirects an addition when the base then moves to another family', () => {
    const add: Intent = {
      type: 'add-basetype',
      target: { typePath: 'levelling', tier: 't1' },
      payload: { value: 'Sapphire Ring' },
      timestamp: 1,
    }
    const on = move('Sapphire Ring', 't1', 't2', 2)
    Object.assign(on.payload, { fromTypePath: 'levelling' })
    const out = compactIntents([add, on])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ type: 'add-basetype', target: { typePath: 'rings', tier: 't2' } })
  })

  it('remembers the family a base came from, and cancels only a move back to it', () => {
    const first = move('Sapphire Ring', 't1', 't2', 1)
    Object.assign(first.payload, { fromTypePath: 'levelling' })
    const again = compactIntents([first, move('Sapphire Ring', 't2', 't1', 2)])
    expect(again).toHaveLength(1)
    expect(again[0].payload).toEqual({ value: 'Sapphire Ring', fromTier: 't1', fromTypePath: 'levelling' })
  })

  it('drops an earlier move when the same base is later removed', () => {
    const out = compactIntents([move('Sapphire Ring', 't1', 't2', 1), remove('Sapphire Ring', 't2', 2)])
    // The online filter still names it in t1, so it has to come out of there too.
    expect(out.map((i) => [i.type, i.target.tier])).toEqual([
      ['remove-basetype', 't1'],
      ['remove-basetype', 't2'],
    ])
  })

  it('drops an earlier removal when the same base is later moved', () => {
    const out = compactIntents([remove('Sapphire Ring', 't1', 1), move('Sapphire Ring', 't1', 't2', 2)])
    expect(out).toHaveLength(1)
    expect(out[0].type).toBe('move-basetype')
  })

  it('keeps removals of different bases', () => {
    const out = compactIntents([remove('Sapphire Ring', 't1', 1), remove('Ruby Ring', 't1', 2)])
    expect(out).toHaveLength(2)
  })

  it('dedupes repeated removals of the same base from the same tier', () => {
    const out = compactIntents([remove('Sapphire Ring', 't1', 1), remove('Sapphire Ring', 't1', 2)])
    expect(out).toHaveLength(1)
    expect(out[0].timestamp).toBe(2)
  })

  it('keeps removals of the same base from different tiers', () => {
    const out = compactIntents([remove('Sapphire Ring', 't1', 1), remove('Sapphire Ring', 't2', 2)])
    expect(out).toHaveLength(2)
  })

  it('leaves unrelated intents untouched', () => {
    const vis: Intent = {
      type: 'set-visibility',
      target: { typePath: 'rings', tier: 't1' },
      payload: { visibility: 'Hide' },
      timestamp: 1,
    }
    const out = compactIntents([vis, remove('Sapphire Ring', 't1', 2)])
    expect(out).toHaveLength(2)
  })
})

const add = (value: string, tier: string, timestamp: number): Intent => ({
  type: 'add-basetype',
  target: { typePath: 'currency', tier },
  payload: { value },
  timestamp,
})

describe('compactIntents add-basetype', () => {
  it('dedupes the same base into the same tier', () => {
    const out = compactIntents([add('Chaos Orb', 'twisdom', 1), add('Chaos Orb', 'twisdom', 2)])
    expect(out).toHaveLength(1)
    expect(out[0].timestamp).toBe(2)
  })

  it('keeps adds of the same base into different tiers', () => {
    const out = compactIntents([add('Chaos Orb', 'twisdom', 1), add('Chaos Orb', 'tportal', 2)])
    expect(out).toHaveLength(2)
  })

  it('keeps the strip and the add together -- hiding needs both', () => {
    const out = compactIntents([remove('Chaos Orb', 't1', 1), add('Chaos Orb', 'twisdom', 2)])
    expect(out.map((i) => i.type).sort()).toEqual(['add-basetype', 'remove-basetype'])
  })
})

describe('compactIntents move of an added base', () => {
  it('retargets the add, and keeps the removal recorded with it', () => {
    const at = (type: Intent['type'], tier: string, payload: Intent['payload'], timestamp: number): Intent => ({
      type,
      target: { typePath: 'uniques', tier },
      payload,
      timestamp,
    })
    const out = compactIntents([
      at('remove-basetype', 't3', { value: 'Steel Kite Shield' }, 1),
      at('add-basetype', 'hideable', { value: 'Steel Kite Shield' }, 2),
      at('move-basetype', 't1', { value: 'Steel Kite Shield', fromTier: 'hideable' }, 3),
    ])
    expect(out.map((i) => [i.type, i.target.tier])).toEqual([
      ['remove-basetype', 't3'],
      ['add-basetype', 't1'],
    ])
  })
})

describe('compactIntents with a base that several rules name', () => {
  const go = (from: [string, string], to: [string, string], timestamp: number): Intent => ({
    type: 'move-basetype',
    target: { typePath: to[0], tier: to[1] },
    payload: { value: 'Chaos Orb', fromTier: from[1], fromTypePath: from[0] },
    timestamp,
  })
  const drop = (at: [string, string], timestamp: number): Intent => ({
    type: 'remove-basetype',
    target: { typePath: at[0], tier: at[1] },
    payload: { value: 'Chaos Orb' },
    timestamp,
  })

  it('keeps moves in two families apart', () => {
    const log = [go(['currency', 'b'], ['currency', 'a'], 1), go(['leveling', 'b'], ['leveling', 'c'], 2)]
    expect(compactIntents(log)).toEqual(log)
  })

  it('keeps moves out of two tiers of one family apart', () => {
    const log = [go(['currency', 's1'], ['currency', 's2'], 1), go(['currency', 't1'], ['currency', 't2'], 2)]
    expect(compactIntents(log)).toEqual(log)
  })

  it('collapses each chain into its own move', () => {
    const out = compactIntents([
      go(['currency', 'a'], ['currency', 'b'], 1),
      go(['leveling', 'a'], ['leveling', 'b'], 2),
      go(['currency', 'b'], ['currency', 'c'], 3),
      go(['leveling', 'b'], ['leveling', 'c'], 4),
    ])
    expect(out).toEqual([go(['currency', 'a'], ['currency', 'c'], 3), go(['leveling', 'a'], ['leveling', 'c'], 4)])
  })

  it('cancels only the chain that returned home', () => {
    const other = go(['leveling', 'a'], ['leveling', 'b'], 2)
    const out = compactIntents([
      go(['currency', 'a'], ['currency', 'b'], 1),
      other,
      go(['currency', 'b'], ['currency', 'a'], 3),
    ])
    expect(out).toEqual([other])
  })

  it('does not collapse a chain through a tier that several edits filled', () => {
    const log = [
      go(['currency', 'a'], ['currency', 'm'], 1),
      go(['currency', 'b'], ['currency', 'm'], 2),
      go(['currency', 'm'], ['currency', 'c'], 3),
    ]
    expect(compactIntents(log)).toEqual(log)
  })

  it('does not collapse a chain through a tier that already named the base', () => {
    // Its own copy left with the second move, so that tier still has to be emptied.
    const into = go(['currency', 'a'], ['currency', 'm'], 1)
    into.payload = { ...into.payload, alreadyNamed: true } as Intent['payload']
    const log = [into, go(['currency', 'm'], ['currency', 'c'], 2)]
    expect(compactIntents(log)).toEqual(log)
  })

  it('does not collapse a chain past an edit that refilled its first tier', () => {
    const log = [
      go(['currency', 'a'], ['currency', 'b'], 1),
      go(['leveling', 'x'], ['currency', 'a'], 2),
      go(['currency', 'b'], ['currency', 'c'], 3),
    ]
    expect(compactIntents(log)).toEqual(log)
  })

  it('keeps an addition that a later move took the base out of, when it is added again', () => {
    const put = (timestamp: number): Intent => ({
      type: 'add-basetype',
      target: { typePath: 'currency', tier: 'm' },
      payload: { value: 'Chaos Orb', alreadyNamed: true },
      timestamp,
    })
    const log = [put(1), go(['currency', 'm'], ['currency', 'c'], 2), put(3)]
    expect(compactIntents(log)).toEqual(log)
  })

  it('keeps the first addition in place when the base is added again', () => {
    const put = (timestamp: number, extra = {}): Intent => ({
      type: 'add-basetype',
      target: { typePath: 'currency', tier: 'm' },
      payload: { value: 'Chaos Orb', ...extra },
      timestamp,
    })
    // The removal in between relied on the addition: it left the tier with a base to name.
    const other: Intent = {
      type: 'remove-basetype',
      target: { typePath: 'currency', tier: 'm' },
      payload: { value: 'Divine Orb' },
      timestamp: 2,
    }
    expect(compactIntents([put(1), other, put(3, { alreadyNamed: true })])).toEqual([put(1), other])
  })

  it('removes only what is still in the tier, not a base that has since moved on', () => {
    const into = go(['currency', 'a'], ['currency', 'm'], 1)
    into.payload = { ...into.payload, alreadyNamed: true } as Intent['payload']
    const on = go(['currency', 'm'], ['currency', 'c'], 2)
    const out = compactIntents([into, on, go(['leveling', 'x'], ['currency', 'm'], 3), drop(['currency', 'm'], 4)])
    expect(out).toEqual([into, on, drop(['leveling', 'x'], 3), drop(['currency', 'm'], 4)])
  })

  it('keeps a removal in one family when the base moves in another', () => {
    const log = [drop(['currency', 'b'], 1), go(['leveling', 'b'], ['leveling', 'c'], 2)]
    expect(compactIntents(log)).toEqual(log)
  })

  it('keeps a move in one family when the base is removed from another', () => {
    const log = [go(['currency', 'b'], ['currency', 'a'], 1), drop(['leveling', 'b'], 2)]
    expect(compactIntents(log)).toEqual(log)
  })

  it('names the family when a move logged without one carries on into another', () => {
    const old = go(['currency', 'b'], ['currency', 'a'], 1)
    old.payload = { value: 'Chaos Orb', fromTier: 'b' }
    const out = compactIntents([old, go(['currency', 'a'], ['leveling', 'c'], 2)])
    expect(out).toEqual([go(['currency', 'b'], ['leveling', 'c'], 2)])
  })
})
