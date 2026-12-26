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
    expect(out).toHaveLength(1)
    expect(out[0].type).toBe('remove-basetype')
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
