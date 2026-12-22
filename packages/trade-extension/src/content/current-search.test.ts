import { describe, expect, it, vi } from 'vitest'
import { encodeQuerySlug } from '../site/slug'
import { createCurrentSearch } from './current-search'

describe('createCurrentSearch', () => {
  it('holds tap queries and notifies only on change', () => {
    const s = createCurrentSearch()
    const cb = vi.fn()
    s.onChange(cb)
    const q = { stats: [] }
    s.setFromTap(q)
    s.setFromTap(q)
    expect(s.get()).toBe(q)
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('decodes the URL slug when no tap query arrived', async () => {
    const s = createCurrentSearch()
    const q = { status: { option: 'online' } }
    await s.routeChanged(await encodeQuerySlug(q))
    expect(s.get()).toEqual(q)
  })

  it('keeps the tap query when its id is the route slug', async () => {
    const s = createCurrentSearch()
    const tapQ = { from: 'tap' }
    const slug = await encodeQuerySlug({ from: 'slug' })
    s.setFromTap(tapQ, slug)
    await s.routeChanged(slug)
    expect(s.get()).toBe(tapQ)
  })

  it('back/forward: tap for A then a route to B within 5s decodes B', async () => {
    let t = 1000
    const s = createCurrentSearch(() => t)
    const slugA = await encodeQuerySlug({ from: 'A' })
    s.setFromTap({ from: 'A' }, slugA)
    t += 100
    await s.routeChanged(await encodeQuerySlug({ from: 'B' }))
    expect(s.get()).toEqual({ from: 'B' })
  })

  it('trusts a recent tap on a non-query slug, drops it once stale', async () => {
    let t = 1000
    const s = createCurrentSearch(() => t)
    s.setFromTap({ a: 1 }, 'id')
    t += 100
    await s.routeChanged('short')
    expect(s.get()).toEqual({ a: 1 })
    t += 60_000
    await s.routeChanged('short')
    expect(s.get()).toBeNull()
  })

  it('a tap arriving while decode is in flight wins', async () => {
    const s = createCurrentSearch()
    const p = s.routeChanged(await encodeQuerySlug({ from: 'slug' }))
    s.setFromTap({ from: 'tap' }, 'x')
    await p
    expect(s.get()).toEqual({ from: 'tap' })
  })

  it('clears the query for a non-query slug or undecodable slug', async () => {
    let t = 0
    const s = createCurrentSearch(() => t)
    s.setFromTap({ a: 1 })
    t += 60_000
    await s.routeChanged('H4sInotgzip')
    expect(s.get()).toBeNull()
    s.setFromTap({ a: 1 })
    t += 60_000
    await s.routeChanged('shortid')
    expect(s.get()).toBeNull()
  })

  it('queryOf gives the query only for the search it belongs to', async () => {
    const s = createCurrentSearch()
    const slug = await encodeQuerySlug({ from: 'slug' })
    s.setFromTap({ from: 'tap' }, 'Ab12')
    expect(s.queryOf('Ab12')).toEqual({ from: 'tap' })
    // Still the current one for a moment, but not this search's.
    await s.routeChanged('Zz99')
    expect(s.get()).toEqual({ from: 'tap' })
    expect(s.queryOf('Zz99')).toBeNull()
    await s.routeChanged(slug)
    expect(s.queryOf(slug)).toEqual({ from: 'slug' })
    expect(s.queryOf('Ab12')).toBeNull()
    s.setFromTap({ from: 'tap' })
    expect(s.queryOf(slug)).toBeNull()
  })
})
