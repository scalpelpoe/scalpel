import { describe, expect, it } from 'vitest'
import type { ParsedFolder } from '../bookmarks/bt-format'
import { otherGameCounts, planImport } from './import-plan'
import { folder, trade } from './story-env'

const parsedOf = (title: string, trades: Array<{ title: string; slug: string }>, game: 'poe1' | 'poe2' = 'poe1') =>
  ({
    folder: { title, game, icon: null, archivedAt: null },
    archivedAt: null,
    skippedTrades: 0,
    trades: trades.map((t) => ({ ...t, game, type: 'search', query: null, league: null, completedAt: null })),
  }) as ParsedFolder

describe('planImport', () => {
  const saved = folder('Rings', null)
  const existing = {
    folders: [saved],
    trades: [trade(saved, 'Opal', { slug: 'a', order: 0 }), trade(saved, 'Vermillion', { slug: 'b', order: 1 })],
  }

  it('drops exact copies of saved folders (same game, title and trades in order)', () => {
    const plan = planImport(existing, [
      parsedOf('Rings', [
        { title: 'Opal', slug: 'a' },
        { title: 'Vermillion', slug: 'b' },
      ]),
    ])
    expect(plan).toEqual({ fresh: [], duplicates: 1 })
  })

  it('keeps anything that differs: a trade, the order, the title or the game', () => {
    const variants = [
      parsedOf('Rings', [{ title: 'Opal', slug: 'a' }]),
      parsedOf('Rings', [
        { title: 'Vermillion', slug: 'b' },
        { title: 'Opal', slug: 'a' },
      ]),
      parsedOf('Rings 2', [
        { title: 'Opal', slug: 'a' },
        { title: 'Vermillion', slug: 'b' },
      ]),
      parsedOf(
        'Rings',
        [
          { title: 'Opal', slug: 'a' },
          { title: 'Vermillion', slug: 'b' },
        ],
        'poe2',
      ),
    ]
    expect(planImport(existing, variants)).toEqual({ fresh: variants, duplicates: 0 })
  })

  it('dedupes repeats inside one paste', () => {
    const a = parsedOf('Belts', [{ title: 'Heavy', slug: 'z' }])
    expect(planImport({ folders: [], trades: [] }, [a, a])).toEqual({ fresh: [a], duplicates: 1 })
  })

  it('counts folders for other games', () => {
    expect(otherGameCounts([parsedOf('a', []), parsedOf('b', [], 'poe2'), parsedOf('c', [], 'poe2')], 'poe1')).toEqual({
      poe2: 2,
    })
  })
})
