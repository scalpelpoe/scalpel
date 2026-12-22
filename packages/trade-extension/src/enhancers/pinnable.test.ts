// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { fixtureRows, listing, makeCtx } from '../content/test-helpers'
import { createPinsStore, PINS_CAP } from '../pins/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { createPinnable } from './pinnable'

const setup = async (hydrate = true) => {
  const mem = createMemoryStorage()
  const pins = createPinsStore({ kv: mem.kv, hub: mem.hub })
  if (hydrate) await pins.hydrate()
  return { pins, e: createPinnable(pins) }
}
const hosts = (r: Element) => r.querySelectorAll('[data-st-pin]')
const btn = (r: Element) => hosts(r)[0]?.shadowRoot?.querySelector('button') as HTMLButtonElement

afterEach(() => {
  document.body.innerHTML = ''
})

describe('pinnable', () => {
  it('adds one button per row and clicking pins the listing', async () => {
    const { pins, e } = await setup()
    const { rows } = fixtureRows('poe1', 2)
    const ctx = makeCtx()()
    e.apply(rows[0], listing('a'), ctx)
    e.apply(rows[1], listing('b'), ctx)
    e.apply(rows[0], listing('a'), ctx) // idempotent
    expect(hosts(rows[0])).toHaveLength(1)
    expect(hosts(rows[1])).toHaveLength(1)
    expect(hosts(rows[0])[0].parentElement?.matches(ctx.selectors.detailsButtons)).toBe(true)
    expect(btn(rows[0]).getAttribute('aria-pressed')).toBe('false')
    btn(rows[0]).click()
    const pinned = pins.getState().pins
    expect(pinned).toHaveLength(1)
    expect(pinned[0]).toMatchObject({ listingId: 'a', game: 'poe1' })
    expect(btn(rows[0]).getAttribute('aria-pressed')).toBe('true')
    expect(btn(rows[1]).getAttribute('aria-pressed')).toBe('false')
    btn(rows[0]).click()
    expect(pins.getState().pins).toHaveLength(0)
    expect(btn(rows[0]).getAttribute('aria-pressed')).toBe('false')
  })

  it('stores the search slug and league for the Pinned page link', async () => {
    const { pins, e } = await setup()
    const { rows } = fixtureRows('poe1', 1)
    const ctx = makeCtx({ location: { ...makeCtx()().location, slug: 'abc123' } })()
    e.apply(rows[0], listing('a'), ctx)
    btn(rows[0]).click()
    expect(pins.getState().pins[0]).toMatchObject({ searchSlug: 'abc123', league: 'Standard' })
  })

  it('follows pins changed elsewhere (the sidebar)', async () => {
    const { pins, e } = await setup()
    const { rows } = fixtureRows('poe1', 1)
    e.apply(rows[0], listing('a'), makeCtx()())
    pins.getState().pin({ listingId: 'a', game: 'poe1', listing: listing('a'), pinnedAt: new Date().toISOString() })
    expect(btn(rows[0]).getAttribute('aria-pressed')).toBe('true')
    pins.getState().clear()
    expect(btn(rows[0]).getAttribute('aria-pressed')).toBe('false')
  })

  it('is disabled with a reason before hydrate, and enabled once ready', async () => {
    const { pins, e } = await setup(false)
    const { rows } = fixtureRows('poe1', 1)
    e.apply(rows[0], listing('a'), makeCtx()())
    expect(btn(rows[0]).disabled).toBe(true)
    expect(btn(rows[0]).title).toMatch(/loading/i)
    btn(rows[0]).click()
    await pins.hydrate()
    expect(btn(rows[0]).disabled).toBe(false)
  })

  it('is disabled with a reason when the store is read-only', async () => {
    const { pins, e } = await setup()
    pins.setState({ readOnly: true })
    const { rows } = fixtureRows('poe1', 1)
    e.apply(rows[0], listing('a'), makeCtx()())
    expect(btn(rows[0]).disabled).toBe(true)
    expect(btn(rows[0]).title).toMatch(/newer version/)
  })

  it('cleanup removes the button', async () => {
    const { e } = await setup()
    const { rows } = fixtureRows('poe1', 1)
    e.apply(rows[0], listing('a'), makeCtx()())
    e.cleanup?.(rows[0])
    expect(hosts(rows[0])).toHaveLength(0)
  })

  it('says pinning drops the oldest pin once the cap is reached', async () => {
    const { pins, e } = await setup()
    const { rows } = fixtureRows('poe1', 1)
    e.apply(rows[0], listing('new'), makeCtx()())
    expect(btn(rows[0]).title).not.toMatch(/oldest/)
    for (let i = 0; i < PINS_CAP; i++)
      pins
        .getState()
        .pin({ listingId: `p${i}`, game: 'poe1', listing: listing(`p${i}`), pinnedAt: '2026-01-01T00:00:00Z' })
    expect(btn(rows[0]).title).toMatch(/removes the oldest one/)
    btn(rows[0]).click()
    expect(pins.getState().pins).toHaveLength(PINS_CAP)
    expect(pins.getState().pins.some((p) => p.listingId === 'p0')).toBe(false)
  })
})
