import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryStorage } from '../storage/memory-kv'
import { getRates, type PriceDeps } from './prices'

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../test/fixtures/ninja/${name}`, import.meta.url), 'utf8'))
const poe1 = fixture('poe1-dense.json')
const poe2 = fixture('poe2-exchange.json')

function makeDeps(response: unknown, start = 1_000_000) {
  let t = start
  const fetchJson = vi.fn(async (_url: string): Promise<unknown> => response)
  const deps: PriceDeps = {
    fetchJson,
    kv: createMemoryStorage().kv,
    now: () => t,
  }
  return {
    deps,
    fetchJson,
    advance(ms: number) {
      t += ms
    },
  }
}

describe('getRates', () => {
  it('parses PoE1 chaosPerDivine and trade-id values from the dense overview', async () => {
    const { deps, fetchJson } = makeDeps(poe1)
    const rates = await getRates('poe1', 'Standard', deps)
    expect(rates).not.toBeNull()
    expect(rates?.game).toBe('poe1')
    expect(rates?.league).toBe('Standard')
    expect(rates?.chaosPerDivine).toBeCloseTo(829.2)
    expect(rates?.chaosValue.chaos).toBe(1)
    expect(rates?.chaosValue.divine).toBeCloseTo(829.2)
    expect(rates?.chaosValue.exalted).toBeCloseTo(4.67)
    expect(rates?.chaosValue.alch).toBeCloseTo(0.08292)
    expect(rates?.chaosValue.mirror).toBeGreaterThan(1_000_000)
    expect(rates?.fetchedAt).toBe(1_000_000)
    expect(fetchJson).toHaveBeenCalledTimes(1)
    expect(fetchJson.mock.calls[0][0]).toMatch(
      /^https:\/\/poe\.ninja\/poe1\/api\/economy\/current\/dense\/overviews\?league=Standard/,
    )
  })

  it('parses PoE2 rates in exalted, the PoE2 base currency', async () => {
    const { deps, fetchJson } = makeDeps(poe2)
    const rates = await getRates('poe2', 'Standard', deps)
    expect(rates?.game).toBe('poe2')
    expect(rates?.chaosPerDivine).toBeCloseTo(40)
    expect(rates?.chaosValue.exalted).toBe(1)
    expect(rates?.chaosValue.divine).toBeCloseTo(40)
    expect(rates?.chaosValue.chaos).toBeCloseTo(1 / 0.6)
    expect(rates?.chaosValue.regal).toBeCloseTo(0.5556)
    expect(rates?.chaosValue.aug).toBeCloseTo(0.04)
    expect(fetchJson.mock.calls[0][0]).toBe(
      'https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Standard&type=Currency',
    )
  })

  it('serves a second call within 10 minutes from cache and refetches after', async () => {
    const { deps, fetchJson, advance } = makeDeps(poe1)
    await getRates('poe1', 'Standard', deps)
    advance(10 * 60 * 1000 - 1)
    const cached = await getRates('poe1', 'Standard', deps)
    expect(fetchJson).toHaveBeenCalledTimes(1)
    expect(cached?.fetchedAt).toBe(1_000_000)
    advance(1)
    const fresh = await getRates('poe1', 'Standard', deps)
    expect(fetchJson).toHaveBeenCalledTimes(2)
    expect(fresh?.fetchedAt).toBe(1_000_000 + 10 * 60 * 1000)
  })

  it('caches per game and league', async () => {
    const { deps, fetchJson } = makeDeps(poe1)
    await getRates('poe1', 'Standard', deps)
    await getRates('poe1', 'Hardcore', deps)
    await getRates('poe2', 'Standard', deps)
    expect(fetchJson).toHaveBeenCalledTimes(3)
  })

  it('shares one in-flight fetch between concurrent callers', async () => {
    const { deps, fetchJson } = makeDeps(poe1)
    const [a, b] = await Promise.all([getRates('poe1', 'Standard', deps), getRates('poe1', 'Standard', deps)])
    expect(fetchJson).toHaveBeenCalledTimes(1)
    expect(a).toEqual(b)
  })

  it('returns null when the fetch rejects, and retries next time', async () => {
    const { deps, fetchJson, advance } = makeDeps(poe1)
    fetchJson.mockRejectedValueOnce(new Error('net'))
    expect(await getRates('poe1', 'Standard', deps)).toBeNull()
    advance(60_000)
    expect(await getRates('poe1', 'Standard', deps)).not.toBeNull()
  })

  it('returns null for a league ninja does not know', async () => {
    const empty2 = { core: { items: [], rates: {}, primary: 'chaos', secondary: 'divine' }, lines: [], items: [] }
    expect(await getRates('poe2', 'Nope', makeDeps(empty2).deps)).toBeNull()
    expect(await getRates('poe1', 'Nope', makeDeps({ currencyOverviews: [], itemOverviews: [] }).deps)).toBeNull()
    expect(await getRates('poe1', 'Nope', makeDeps(null).deps)).toBeNull()
    expect(await getRates('poe1', '', makeDeps(poe1).deps)).toBeNull()
  })

  it('negative-caches a null result for 60s per game and league', async () => {
    const { deps, fetchJson, advance } = makeDeps({ currencyOverviews: [], itemOverviews: [] })
    expect(await getRates('poe1', 'Nope', deps)).toBeNull()
    advance(59_999)
    expect(await getRates('poe1', 'Nope', deps)).toBeNull()
    expect(fetchJson).toHaveBeenCalledTimes(1)
    await getRates('poe1', 'Other', deps)
    expect(fetchJson).toHaveBeenCalledTimes(2)
    advance(1)
    await getRates('poe1', 'Nope', deps)
    expect(fetchJson).toHaveBeenCalledTimes(3)
  })

  it('still returns parsed rates when the kv write fails', async () => {
    const { deps } = makeDeps(poe1)
    deps.kv.set = async () => {
      throw new Error('quota')
    }
    expect((await getRates('poe1', 'Standard', deps))?.chaosPerDivine).toBeCloseTo(829.2)
  })

  it('url-encodes league names with spaces', async () => {
    const one = makeDeps(poe1)
    await getRates('poe1', 'Hardcore Mercenaries', one.deps)
    expect(one.fetchJson.mock.calls[0][0]).toContain('league=Hardcore%20Mercenaries')
    expect(one.fetchJson.mock.calls[0][0]).not.toContain(' ')
    const two = makeDeps(poe2)
    await getRates('poe2', 'HC Conquerors of Wraeclast', two.deps)
    expect(two.fetchJson.mock.calls[0][0]).toContain('league=HC%20Conquerors%20of%20Wraeclast&type=Currency')
  })

  it('ignores a malformed cache entry', async () => {
    const { deps, fetchJson } = makeDeps(poe1)
    await deps.kv.set('rates:poe1:Standard', { junk: true })
    expect(await getRates('poe1', 'Standard', deps)).not.toBeNull()
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })
})
