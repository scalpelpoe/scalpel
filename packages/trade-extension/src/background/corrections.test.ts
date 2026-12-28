import { describe, expect, it, vi } from 'vitest'
import type { ListingRecord } from '../mod-pools/listings'
import type { ModPools } from '../mod-pools/types'
import type { Game } from '../site/location'
import { createMemoryStorage } from '../storage/memory-kv'
import { createCorrections, isLearnRequest, type LearnRequest } from './corrections'

const DAY = 24 * 60 * 60 * 1000

/** `own` is on the Cobalt Jewel; the other 100 are not. */
const OTHERS = Array.from({ length: 100 }, (_, i) => `s${i}`)
const pools: ModPools = {
  schemaVersion: 1,
  ids: ['own', ...OTHERS],
  unexplained: [],
  sets: [[], [0]],
  bases: Object.fromEntries(
    ['Cobalt Jewel', ...Array.from({ length: 40 }, (_, i) => `Jewel ${i}`)].map((base) => [base, ['jewel.base', 1, 0]]),
  ),
  uniques: {},
  categories: { 'jewel.base': { label: 'Base Jewel', leaves: ['jewel.base'] } },
  unmatched: 0,
}

const record = (over: Partial<ListingRecord> = {}): ListingRecord => ({
  id: 'x',
  name: null,
  type: 'Cobalt Jewel',
  rarity: 'rare',
  identified: true,
  ids: ['own', 's1'],
  ...over,
})

const request = (over: Partial<LearnRequest> = {}): LearnRequest => ({
  type: 'itemModsLearn',
  game: 'poe1',
  league: 'Covens',
  category: null,
  records: [record()],
  ...over,
})

function setup(file: ModPools | null = pools) {
  const { kv, data } = createMemoryStorage()
  const set = vi.spyOn(kv, 'set')
  let day = 1000
  const make = () => createCorrections({ kv, pools: { get: async () => file }, now: () => day * DAY })
  return {
    kv,
    set,
    make,
    corrections: make(),
    stored: (game: Game = 'poe1') => data.get(`mod-fixes:${game}`),
    store: (v: unknown) => void data.set('mod-fixes:poe1', v),
    onDay: (n: number) => void (day = 1000 + n),
  }
}

const LEARNED = { 'base:Cobalt Jewel': ['s1'] }

const listedOnCobalt: ModPools = { ...pools, uniques: { "Watcher's Eye": { 'Cobalt Jewel': 1 } } }

describe('createCorrections', () => {
  it('learns a hidden stat from a listing, and still has it after a restart', async () => {
    const { corrections, make } = setup()
    expect(await corrections.learn(request())).toEqual({
      learned: 1,
      mods: 2,
      hidden: [{ item: 'Cobalt Jewel', id: 's1' }],
    })
    expect(await corrections.get('poe1')).toEqual(LEARNED)
    expect(await make().get('poe1')).toEqual(LEARNED)
    expect(await corrections.get('poe2')).toEqual({})
  })

  it('keeps one stat of a unique on an unlisted base for both searches, and reports it once', async () => {
    const { corrections } = setup(listedOnCobalt)
    const eye = record({ name: "Watcher's Eye", type: 'Jewel 0', rarity: 'unique', ids: ['s1'] })
    expect(await corrections.learn(request({ records: [eye] }))).toEqual({
      learned: 2,
      mods: 1,
      hidden: [{ item: "Watcher's Eye", id: 's1' }],
    })
    expect(await corrections.get('poe1')).toEqual({ "unique:Watcher's Eye": ['s1'], 'uniques:Jewel 0': ['s1'] })
  })

  it('counts a correction once, and reports what the file hides every time', async () => {
    const { corrections } = setup()
    expect(await corrections.learn(request({ records: [record(), record()] }))).toMatchObject({ learned: 1, mods: 4 })
    expect(await corrections.learn(request())).toMatchObject({ learned: 0, mods: 2, hidden: [{ id: 's1' }] })
  })

  it('teaches the searched category about a base that is not in the data', async () => {
    const { corrections } = setup()
    const records = [record({ type: 'New Jewel' })]
    expect(await corrections.learn(request({ records }))).toEqual({ learned: 0, mods: 0, hidden: [] })
    await corrections.learn(request({ records, category: 'jewel.base' }))
    expect(await corrections.get('poe1')).toEqual({ 'category:jewel.base': ['s1'] })
  })

  it.each([
    'Standard',
    'Hardcore',
    'Ruthless',
    'Hardcore Ruthless',
    'SSF Standard',
    'HC SSF Ruthless',
    'Solo Self-Found',
    'Fun Times (PL12345)',
    '',
    ' ',
  ])('learns nothing in the league "%s"', async (league) => {
    const { corrections, set } = setup()
    expect(await corrections.learn(request({ league }))).toMatchObject({ learned: 0 })
    expect(set).not.toHaveBeenCalled()
  })

  it.each(['Covens', 'Hardcore Covens', 'HC SSF Ruthless Covens'])('learns in the league "%s"', async (league) => {
    const { corrections } = setup()
    expect(await corrections.learn(request({ league }))).toMatchObject({ learned: 1 })
  })

  it('forgets a correction 120 days after it was last seen', async () => {
    const { corrections, onDay } = setup()
    await corrections.learn(request())
    onDay(100)
    expect(await corrections.learn(request())).toMatchObject({ learned: 0 })
    onDay(219)
    expect(await corrections.get('poe1')).toEqual(LEARNED)
    onDay(220)
    expect(await corrections.get('poe1')).toEqual({})
    expect(await corrections.learn(request())).toMatchObject({ learned: 1 })
  })

  it('writes only what is new, or was last seen over a day ago', async () => {
    const { corrections, set, onDay } = setup()
    await corrections.learn(request())
    await corrections.learn(request())
    await corrections.learn(request({ records: [record({ ids: ['own'] })] }))
    onDay(1)
    await corrections.learn(request())
    expect(set).toHaveBeenCalledOnce()
    onDay(1.1)
    await corrections.learn(request())
    expect(set).toHaveBeenCalledTimes(2)
  })

  it('keeps 3,000 of a game, and drops those seen longest ago', async () => {
    const { corrections, onDay } = setup()
    const learnOn = (jewel: number) =>
      corrections.learn(request({ records: [record({ type: `Jewel ${jewel}`, ids: OTHERS })] }))
    for (let i = 0; i < 30; i++) {
      onDay(i)
      await learnOn(i)
    }
    // Seen again, so it is not the oldest any more.
    onDay(30)
    await learnOn(0)
    await learnOn(30)
    const fixes = await corrections.get('poe1')
    expect(Object.values(fixes).flat()).toHaveLength(3000)
    expect(fixes['base:Jewel 0']).toHaveLength(100)
    expect(fixes['base:Jewel 1']).toBeUndefined()
    expect(fixes['base:Jewel 30']).toHaveLength(100)
  })

  it('loses nothing when two tabs teach at once', async () => {
    const { corrections } = setup()
    await Promise.all(['s1', 's2'].map((id) => corrections.learn(request({ records: [record({ ids: [id] })] }))))
    expect(await corrections.get('poe1')).toEqual({ 'base:Cobalt Jewel': ['s1', 's2'] })
  })

  it.each([
    'junk',
    null,
    ['base:Cobalt Jewel'],
    { 'base:Cobalt Jewel': 'junk' },
    { 'base:Cobalt Jewel': ['s1'] },
    { 'base:Cobalt Jewel': { s1: 'yesterday' } },
  ])('takes the corrupt stored value %o for empty, and learns over it', async (value) => {
    const { corrections, store } = setup()
    store(value)
    expect(await corrections.get('poe1')).toEqual({})
    expect(await corrections.learn(request())).toMatchObject({ learned: 1 })
    expect(await corrections.get('poe1')).toEqual(LEARNED)
  })

  it('learns nothing without a data file', async () => {
    const { corrections, set } = setup(null)
    expect(await corrections.learn(request())).toEqual({ learned: 0, mods: 0, hidden: [] })
    expect(set).not.toHaveBeenCalled()
  })

  it('ignores the records past the first 100, and broken ones', async () => {
    const { corrections } = setup()
    const records = [null, { id: 1 }, ...Array.from({ length: 97 }, () => record({ ids: ['own'] }))]
    await corrections.learn(request({ records: [...records, record(), record({ ids: ['s2'] })] }))
    expect(await corrections.get('poe1')).toEqual(LEARNED)
  })

  it('neither learns nor wipes anything while the storage fails, and works again afterwards', async () => {
    const { corrections, kv, set } = setup()
    vi.spyOn(kv, 'get').mockRejectedValueOnce(new Error('no'))
    expect(await corrections.learn(request())).toMatchObject({ learned: 0 })
    expect(set).not.toHaveBeenCalled()
    set.mockRejectedValueOnce(new Error('full'))
    expect(await corrections.learn(request())).toMatchObject({ learned: 0 })
    expect(await corrections.learn(request())).toMatchObject({ learned: 1 })
  })
})

describe('isLearnRequest', () => {
  it('accepts a well-formed request', () => {
    expect(isLearnRequest(request())).toBe(true)
    expect(isLearnRequest(request({ game: 'poe2', category: 'jewel.base', records: [] }))).toBe(true)
  })

  it.each([
    null,
    { ...request(), type: 'itemMods' },
    { ...request(), game: 'poe3' },
    { ...request(), league: undefined },
    { ...request(), league: 'x'.repeat(129) },
    { ...request(), category: undefined },
    { ...request(), category: 'x'.repeat(129) },
    { ...request(), records: {} },
  ])('rejects %o', (message) => expect(isLearnRequest(message)).toBe(false))
})
