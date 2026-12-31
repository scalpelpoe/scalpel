import { describe, expect, it } from 'vitest'
import { GLOBAL_KEY } from './context-key'
import { CounterStore } from './counter-store'
import { forgetListed, listLearned } from './learned-list'

const NOW = 1_000_000
const LIFE = 'explicit.life'
const RINGS = [GLOBAL_KEY, 'Rare|Rings', 'Rare|Rings|-', 'Rare|Rings|-|-']
const HEADHUNTER = [GLOBAL_KEY, 'u|Headhunter']

function store() {
  const s = new CounterStore({ load: () => ({}), save: () => {} })
  const see = (rungs: string[], id: string, enabled: boolean, base: boolean | undefined, times = 3, at = NOW): void => {
    for (let i = 0; i < times; i++) s.recordObservation(rungs, id, enabled, at, base)
  }
  return { s, see }
}

describe('listLearned', () => {
  it('lists what changes a default, for a class and for a unique', () => {
    const { s, see } = store()
    see(RINGS, LIFE, true, false)
    see(HEADHUNTER, 'explicit.dex', false, true, 3, NOW + 1)
    expect(listLearned(s, 'eager', NOW + 1)).toEqual([
      { scope: 'class', value: 'Rings', id: LIFE, enabled: true },
      { scope: 'unique', value: 'Headhunter', id: 'explicit.dex', enabled: false },
    ])
  })

  it('leaves out filters that stay at their default, and ones with an unknown default', () => {
    const { s, see } = store()
    see(RINGS, LIFE, false, false)
    see(RINGS, 'explicit.old', true, undefined)
    expect(listLearned(s, 'eager', NOW)).toEqual([])
  })

  it('keeps a preference listed when some items already have it by default', () => {
    const { s, see } = store()
    see(RINGS, LIFE, true, false)
    see(RINGS, LIFE, true, true, 1)
    expect(listLearned(s, 'eager', NOW)).toHaveLength(1)
  })

  it('needs the evidence the mode asks for, and lists nothing when learning is off', () => {
    const { s, see } = store()
    see(RINGS, LIFE, true, false)
    expect(listLearned(s, 'conservative', NOW)).toEqual([])
    expect(listLearned(s, 'off', NOW)).toEqual([])
  })

  it('merges the contexts of one class, and the best known one decides', () => {
    const { s, see } = store()
    see([GLOBAL_KEY, 'Magic|Rings', 'Magic|Rings|-', 'Magic|Rings|-|-'], LIFE, false, true, 2)
    see(RINGS, LIFE, true, false, 9)
    expect(listLearned(s, 'eager', NOW)).toEqual([{ scope: 'class', value: 'Rings', id: LIFE, enabled: true }])
  })
})

describe('forgetListed', () => {
  it('forgets every context of that class and nothing else', () => {
    const { s, see } = store()
    see(RINGS, LIFE, true, false)
    see(RINGS, 'explicit.mana', true, false)
    see([GLOBAL_KEY, 'Magic|Rings', 'Magic|Rings|-', 'Magic|Rings|-|-'], LIFE, true, false)
    see([GLOBAL_KEY, 'u|Rings'], LIFE, true, false)
    forgetListed(s, { scope: 'class', value: 'Rings', id: LIFE })
    expect(listLearned(s, 'eager', NOW).map((l) => [l.scope, l.id])).toEqual([
      ['class', 'explicit.mana'],
      ['unique', LIFE],
    ])
  })
})
