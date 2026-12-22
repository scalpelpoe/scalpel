// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TierDataset } from '@shared/data/tiers/types'
import poe1 from '../../test/fixtures/poe1/fetch-response.json'
import poe2 from '../../test/fixtures/poe2/fetch-response.json'
import legacy from '../../test/fixtures/poe2-legacy/fetch-response.json'
import { resolveTierContext, type TierContextReply, type TierContextRequest } from '../background/tiers'
import { observeRows } from '../content/row-observer'
import { fixtureRows, location1, makeCtx, stubRaf, tick } from '../content/test-helpers'
import { ListingStore } from '../listings/store'
import { defaultSettings } from '../settings/store'
import { normalizeListing, type RawListing } from '../listings/normalize'
import type { Listing } from '../listings/types'
import { bundledSelectors } from '../site/selectors'
import { createTierBadges, defaultGetTierContext, rollPercent } from './tier-badges'

afterEach(() => {
  document.body.innerHTML = ''
})

const FIXTURES = {
  poe1: poe1.result,
  poe2: poe2.result,
  'poe2-legacy': legacy.result,
} as const
const listings = (dir: keyof typeof FIXTURES): Listing[] =>
  (FIXTURES[dir] as unknown as RawListing[]).map((r) => normalizeListing(r))

const ctxFor = (dir: keyof typeof FIXTURES) => {
  const game = dir === 'poe1' ? 'poe1' : 'poe2'
  return makeCtx({ location: { ...location1, game }, selectors: bundledSelectors.games[game] })()
}
const STR = 'explicit.stat_4080418644' // +42 to Strength, S3 [38-42]
const LIFE = 'explicit.stat_3299347043' // +41 to maximum Life, P5 [40-54]
const none = async (): Promise<TierContextReply | null> => ({})
const titleOf = (row: Element, statId: string) =>
  row
    .querySelector(`[data-field="stat.${statId}"]`)
    ?.parentElement?.querySelector('[data-st-tier]')
    ?.getAttribute('title')

describe('tierBadges (tier context on the native tier span)', () => {
  for (const dir of ['poe1', 'poe2', 'poe2-legacy'] as const) {
    it(`decorates every ${dir} fixture mod with a native tier span, none without`, async () => {
      const ls = listings(dir)
      const { rows } = fixtureRows(dir, ls.length)
      const ctx = ctxFor(dir)
      const e = createTierBadges({ getTierContext: none })
      await e.prepare?.(ctx)
      let withNative = 0
      rows.forEach((row, i) => {
        e.apply(row, ls[i], ctx)
        for (const line of row.querySelectorAll(ctx.selectors.modLine)) {
          const native = line.querySelector(ctx.selectors.nativeTier)
          const deco = line.querySelectorAll('[data-st-tier]')
          if (native) {
            withNative++
            expect(deco).toHaveLength(1)
            expect(deco[0]).toBe(native)
          } else expect(deco).toHaveLength(0)
        }
      })
      expect(withNative).toBeGreaterThan(5)
    })
  }

  it('adds no second badge element: the decoration is on the site span itself', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const before = rows[0].querySelectorAll('*').length
    const ctx = ctxFor('poe1')
    const e = createTierBadges({ getTierContext: none })
    await e.prepare?.(ctx)
    e.apply(rows[0], listings('poe1')[0], ctx)
    expect(rows[0].querySelectorAll('*').length).toBe(before)
  })

  it('shows T-rank of N and roll % from the dataset reply', async () => {
    const l = listings('poe1')[0]
    const reply: TierContextReply = { [l.id]: { [STR]: { count: 8 }, [LIFE]: { count: 9 } } }
    const e = createTierBadges({ getTierContext: async () => reply })
    const { rows } = fixtureRows('poe1', 1)
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    await tick()
    expect(titleOf(rows[0], STR)).toBe('T3 of 8, 100% roll')
    expect(titleOf(rows[0], LIFE)).toBe('T5 of 9, 7% roll')
  })

  it('dataset fetch failure still decorates with roll % and no "of N"', async () => {
    for (const getTierContext of [async () => null, async () => Promise.reject(new Error('no bg'))]) {
      document.body.innerHTML = ''
      const { rows } = fixtureRows('poe1', 1)
      const ctx = ctxFor('poe1')
      const e = createTierBadges({ getTierContext })
      await e.prepare?.(ctx)
      e.apply(rows[0], listings('poe1')[0], ctx)
      await tick()
      expect(titleOf(rows[0], STR)).toBe('100% roll')
      expect(titleOf(rows[0], LIFE)).toBe('7% roll')
      expect(rows[0].querySelector('[data-st-tier]')?.getAttribute('style')).toMatch(
        /color: rgba\((236, 118, 118|122, 175, 241), /,
      )
    }
  })

  it('colours stronger tiers more opaquely', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const l = listings('poe1')[0]
    const e = createTierBadges({
      getTierContext: async () => ({ [l.id]: { [STR]: { count: 3 }, [LIFE]: { count: 5 } } }),
    })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    await tick()
    const alpha = (statId: string) =>
      Number(
        /rgba\(\d+, ?\d+, ?\d+, ?([\d.]+)\)/.exec(
          rows[0]
            .querySelector(`[data-field="stat.${statId}"]`)
            ?.parentElement?.querySelector('[data-st-tier]')
            ?.getAttribute('style') ?? '',
        )?.[1],
      )
    // S3 of 3 and P5 of 5 are both the worst tier of their ladder.
    expect(alpha(STR)).toBe(0.5)
    expect(alpha(LIFE)).toBe(0.5)
  })

  it('takes the rank from the site label and drops "of N" when it exceeds the count (R29)', async () => {
    const l = listings('poe1')[0]
    const { rows } = fixtureRows('poe1', 1)
    const e = createTierBadges({
      getTierContext: async () => ({ [l.id]: { [STR]: { count: 2 }, [LIFE]: { count: 9 } } }),
    })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    await tick()
    expect(titleOf(rows[0], STR)).toBe('100% roll') // S3 > 2
    expect(titleOf(rows[0], LIFE)).toBe('T5 of 9, 7% roll')
  })

  it('re-requests a listing whose request was in flight when prepare ran', async () => {
    const l = listings('poe1')[0]
    const { rows } = fixtureRows('poe1', 1)
    const resolvers: Array<(r: TierContextReply) => void> = []
    const getTierContext = vi.fn(() => new Promise<TierContextReply>((r) => resolvers.push(r)))
    const e = createTierBadges({ getTierContext })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    await tick()
    await e.prepare?.(ctx)
    e.cleanup?.(rows[0])
    e.apply(rows[0], l, ctx)
    await tick()
    expect(getTierContext).toHaveBeenCalledTimes(2)
    resolvers[0]({ [l.id]: { [STR]: { count: 99 } } }) // stale epoch: ignored
    resolvers[1]({ [l.id]: { [STR]: { count: 8 } } })
    await tick()
    expect(titleOf(rows[0], STR)).toBe('T3 of 8, 100% roll')
  })

  it('a reply keyed "__proto__" cannot pollute Object.prototype in the content script (I2)', async () => {
    const send = vi.fn(async () => JSON.parse('{"__proto__":{"count":{"count":3}},"a":{"constructor":{"count":2}}}'))
    vi.stubGlobal('chrome', { runtime: { sendMessage: send } })
    try {
      const req = { type: 'tierContext', game: 'poe1', items: [] } as TierContextRequest
      const reply = await defaultGetTierContext(req)
      expect(({} as Record<string, unknown>).count).toBeUndefined()
      expect(reply?.a?.constructor).toEqual({ count: 2 })
    } finally {
      vi.unstubAllGlobals()
      delete (Object.prototype as Record<string, unknown>).count
    }
  })

  it('drops malformed reply entries in the default transport', async () => {
    const send = vi.fn(async () => ({
      a: {
        ok: { count: 4 },
        zero: { count: 0 },
        frac: { count: 1.5 },
        nan: { count: Number.NaN },
        str: { count: '3' },
      },
      b: 7,
    }))
    vi.stubGlobal('chrome', { runtime: { sendMessage: send } })
    try {
      const req = { type: 'tierContext', game: 'poe1', items: [] } as TierContextRequest
      expect(await defaultGetTierContext(req)).toEqual({ a: { ok: { count: 4 } } })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('cleanup restores the row byte for byte, including a pre-existing title and style', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const first = rows[0].querySelector('.lc.l.su, .lc.l.pr') as HTMLElement
    first.setAttribute('title', 'site title')
    first.setAttribute('style', 'color: red')
    const before = rows[0].outerHTML
    const l = listings('poe1')[0]
    const e = createTierBadges({ getTierContext: async () => ({ [l.id]: { [STR]: { count: 8 } } }) })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    await tick()
    expect(rows[0].outerHTML).not.toBe(before)
    e.cleanup?.(rows[0])
    expect(rows[0].outerHTML).toBe(before)
  })

  it('applies a late reply to the already-decorated row only, once', async () => {
    const { rows } = fixtureRows('poe1', 2)
    const ls = listings('poe1')
    let release: (r: TierContextReply) => void = () => {}
    const getTierContext = vi.fn(() => new Promise<TierContextReply>((r) => (release = r)))
    const e = createTierBadges({ getTierContext })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], ls[0], ctx)
    e.apply(rows[1], ls[1], ctx)
    await tick()
    expect(getTierContext).toHaveBeenCalledTimes(1)
    expect(titleOf(rows[0], STR)).toBe('100% roll')
    // The second row is dropped from the page before the answer arrives.
    rows[1].remove()
    const second = rows[1].querySelector('[data-st-tier]')?.getAttribute('title')
    release({ [ls[0].id]: { [STR]: { count: 8 } } })
    await tick()
    expect(titleOf(rows[0], STR)).toBe('T3 of 8, 100% roll')
    expect(rows[1].querySelector('[data-st-tier]')?.getAttribute('title')).toBe(second)
  })

  it('does not decorate a cleaned-up row when its answer arrives late', async () => {
    const { rows } = fixtureRows('poe1', 1)
    const l = listings('poe1')[0]
    let release: (r: TierContextReply) => void = () => {}
    const e = createTierBadges({ getTierContext: () => new Promise<TierContextReply>((r) => (release = r)) })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    const before = rows[0].outerHTML
    e.apply(rows[0], l, ctx)
    await tick()
    e.cleanup?.(rows[0])
    release({ [l.id]: { [STR]: { count: 8 } } })
    await tick()
    expect(rows[0].outerHTML).toBe(before)
  })

  it('sends one batched request per fetch batch, with ranges and base type', async () => {
    const { rows } = fixtureRows('poe1', 4)
    const ls = listings('poe1')
    const getTierContext = vi.fn(async (_r: TierContextRequest) => ({}))
    const e = createTierBadges({ getTierContext })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    rows.forEach((r, i) => e.apply(r, ls[i], ctx))
    await tick()
    expect(getTierContext).toHaveBeenCalledTimes(1)
    const req = getTierContext.mock.calls[0][0]
    expect(req).toMatchObject({ type: 'tierContext', game: 'poe1' })
    expect(req.items.map((i) => i.listingId)).toEqual(ls.map((l) => l.id))
    expect(req.items[0].baseType).toBe('Diamond Ring')
    expect(req.items[0].mods).toContainEqual({
      statId: STR,
      affixName: 'of the Leviathan',
      tier: 'S3',
      ranges: [{ min: 38, max: 42 }],
      aggregated: false,
    })
    // Already answered listings are never asked again.
    rows.forEach((r, i) => {
      e.cleanup?.(r)
      e.apply(r, ls[i], ctx)
    })
    await tick()
    expect(getTierContext).toHaveBeenCalledTimes(1)
  })

  it('a disabled feature sends zero tierContext requests', async () => {
    const raf = stubRaf()
    const { set, rows } = fixtureRows('poe1', 4)
    const ls = listings('poe1')
    const getTierContext = vi.fn(async (_r: TierContextRequest) => ({}))
    const e = createTierBadges({ getTierContext })
    const off = defaultSettings()
    off.enhancers.tierBadges = false
    const store = new ListingStore()
    store.put(ls.slice(0, rows.length))
    const ctx = () => ({ ...ctxFor('poe1'), settings: off })
    const stop = observeRows(set, bundledSelectors.games.poe1, store, [e], ctx)
    await tick()
    raf.flushRaf()
    await tick()
    expect(getTierContext).not.toHaveBeenCalled()
    expect(set.querySelectorAll('[data-st-tier]')).toHaveLength(0)
    stop()
    vi.unstubAllGlobals()
  })

  it('treats an "Adds # to #" mod as aggregated', async () => {
    const { rows } = fixtureRows('poe2-legacy', 3)
    const ls = listings('poe2-legacy')
    const getTierContext = vi.fn(async (_r: TierContextRequest) => ({}))
    const e = createTierBadges({ getTierContext })
    const ctx = ctxFor('poe2-legacy')
    await e.prepare?.(ctx)
    e.apply(rows[2], ls[2], ctx)
    await tick()
    const mod = getTierContext.mock.calls[0][0].items[0].mods.find((m) => m.ranges.length === 2)
    expect(mod?.aggregated).toBe(true)
  })

  it('resolves ranks against the real PoE1 dataset end to end', async () => {
    const data = JSON.parse(
      readFileSync(join(process.cwd(), 'src/shared/data/tiers/tiers-poe1.json'), 'utf8'),
    ) as TierDataset
    const l = listings('poe1')[0]
    const { rows } = fixtureRows('poe1', 1)
    const e = createTierBadges({ getTierContext: async (req) => resolveTierContext(data, req) })
    const ctx = ctxFor('poe1')
    await e.prepare?.(ctx)
    e.apply(rows[0], l, ctx)
    await tick()
    expect(titleOf(rows[0], LIFE)).toBe('T5 of 8, 7% roll')
    expect(titleOf(rows[0], STR)).toBe('T3 of 9, 100% roll')
  })
})

describe('rollPercent', () => {
  it('measures a single value against the native range', () => {
    expect(rollPercent('+41 to maximum Life', '[40\u201454]')).toBe(7)
    expect(rollPercent('0.34% of Physical Attack Damage Leeched as Life', '[0.2\u20140.4]')).toBe(70)
  })
  it('averages the per-stat roll of two-number mods and skips a count mismatch', () => {
    expect(rollPercent('Adds 6 to 10 Physical Damage to Attacks', '[4\u20146 to 9\u201410]')).toBe(100)
    expect(rollPercent('Adds 4 to 9 Physical Damage', '[4\u20146 to 9\u201410]')).toBe(0)
    expect(rollPercent('Gain 1 Charge per 3 seconds', '[1\u20142]')).toBeNull()
  })
  it('compares absolute values for "reduced" mods with negative bounds', () => {
    expect(rollPercent('18% reduced Mana Cost', '[-20\u2014-16]')).toBe(50)
    expect(rollPercent('-18% to something', '[-20\u2014-16]')).toBe(50)
  })
  it('skips fixed ranges and unreadable text, and clamps overrolls', () => {
    expect(rollPercent('+2 to Level', '[2\u20142]')).toBeNull()
    expect(rollPercent('no digits', '[1\u20142]')).toBeNull()
    expect(rollPercent('+78 to maximum Life', '[100\u2014114]')).toBe(0)
    expect(rollPercent('+120 to maximum Life', '[100\u2014114]')).toBe(100)
  })
})
