import { describe, expect, it } from 'vitest'
import { findLosses } from './compare.mjs'

const upTo = (count) => Array.from({ length: count }, (_, i) => i)

/** A file with this many of each. `shown` counts both sets of a base and the set of a unique. */
function file({ ids = 100, bases = 100, uniques = 100, shown = 1000 } = {}) {
  const small = Math.floor(shown / 4)
  const sets = [[], upTo(small), upTo(shown - 2 * small)]
  const named = (count, first, rest) => Object.fromEntries(upTo(count).map((i) => [`N${i}`, i ? rest : first]))
  return {
    ids: upTo(ids).map((i) => `explicit.stat_${i}`),
    unexplained: [],
    sets,
    bases: named(bases, ['accessory.ring', 1, 2], ['accessory.ring', 0, 0]),
    uniques: named(uniques, { 'Iron Ring': 1 }, { 'Iron Ring': 0 }),
  }
}

describe('findLosses', () => {
  const nothing = { problems: [], warnings: [] }
  const kinds = [
    ['ids', 100, 90, 89],
    ['bases', 100, 90, 89],
    ['uniques', 100, 90, 89],
  ]

  it.each([...kinds, ['shown', 1000, 900]])('takes 10%% fewer %s for a normal change', (kind, before, tenth) => {
    expect(findLosses(file({ [kind]: before }), file({ [kind]: tenth }))).toEqual(nothing)
  })

  it.each(kinds)('takes 11%% fewer %s for a broken source, and says how many there are', (kind, before, _, more) => {
    expect(findLosses(file({ [kind]: before }), file({ [kind]: more }))).toEqual({
      problems: [`${kind}: ${before} last time, ${more} now`],
      warnings: [],
    })
  })

  it('warns when less shows, and takes over half gone for a broken source', () => {
    const now = (shown) => findLosses(file({ shown: 1000 }), file({ shown }))
    expect(now(890)).toEqual({ problems: [], warnings: ['shown: 1000 last time, 890 now'] })
    expect(now(500)).toEqual({ problems: [], warnings: ['shown: 1000 last time, 500 now'] })
    expect(now(499)).toEqual({ problems: ['shown: 1000 last time, 499 now'], warnings: [] })
  })

  it('has one line for each kind of loss', () => {
    expect(findLosses(file(), file({ ids: 1, bases: 1, uniques: 1, shown: 4 })).problems).toHaveLength(4)
  })

  it('counts what every base and unique shows, also when they share a set', () => {
    const last = file({ shown: 1000 })
    const next = structuredClone(last)
    // The sets are the same, but the biggest is on no item any more
    next.bases.N0 = ['accessory.ring', 0, 0]
    expect(findLosses(last, next).problems).toEqual(['shown: 1000 last time, 250 now'])
  })

  it('finds no loss when there is more of everything', () => {
    expect(findLosses(file(), file({ ids: 200, bases: 200, uniques: 200, shown: 9000 }))).toEqual(nothing)
  })
})
