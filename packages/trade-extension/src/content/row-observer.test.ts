// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ListingStore } from '../listings/store'
import type { Enhancer } from './enhancers'
import { featureHealth } from './health'
import { createRowObserver, observeRows } from './row-observer'
import { buildResults, listing, makeCtx, markEnhancer, poe1Sel, row, stubRaf, tick } from './test-helpers'

let raf: ReturnType<typeof stubRaf>
beforeEach(() => {
  raf = stubRaf()
  document.body.innerHTML = ''
  featureHealth.setState({ failures: {} })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const settle = async () => {
  await tick()
  raf.flushRaf()
}
const decos = (r: Element, name: string) => r.querySelectorAll(`[data-test-deco="${name}"]`).length

describe('observeRows', () => {
  it('batches all queued rows into a single rAF callback', async () => {
    const { root, set } = buildResults(['a', 'b', 'c'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put(['a', 'b', 'c', 'd'].map(listing))
    observeRows(root, poe1Sel, store, [markEnhancer('x')], makeCtx())
    await tick()
    set.appendChild(row('d'))
    await tick()
    expect(raf.pending()).toBe(1)
    raf.flushRaf()
    for (const id of ['a', 'b', 'c', 'd']) {
      const r = set.querySelector(`[data-id="${id}"]`) as HTMLElement
      expect(decos(r, 'x')).toBe(1)
      expect(r.getAttribute('data-st-listing')).toBe(id)
    }
  })

  it('an enhancer that throws is reported to featureHealth and the other enhancers still apply to every row', async () => {
    const { root, set } = buildResults(['a', 'b'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put(['a', 'b'].map(listing))
    const bad: Enhancer = {
      name: 'bad',
      apply() {
        throw new Error('boom')
      },
    }
    observeRows(root, poe1Sel, store, [bad, markEnhancer('good')], makeCtx())
    await settle()
    for (const r of set.children) expect(decos(r, 'good')).toBe(1)
    expect(featureHealth.getState().failures.bad).toContain('boom')
  })

  it('a throwing prepare is reported and does not stop apply', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    const bad: Enhancer = {
      name: 'badprep',
      prepare() {
        throw new Error('prep')
      },
      apply() {},
    }
    observeRows(root, poe1Sel, store, [bad, markEnhancer('good')], makeCtx())
    await settle()
    expect(decos(set.children[0], 'good')).toBe(1)
    expect(featureHealth.getState().failures.badprep).toContain('prep')
  })

  it('a row whose data-id changes is cleaned up and re-enhanced once', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a'), listing('b')])
    const cleanup = vi.fn()
    const e: Enhancer = { ...markEnhancer('x'), cleanup: (r) => (cleanup(), markEnhancer('x').cleanup?.(r)) }
    observeRows(root, poe1Sel, store, [e], makeCtx())
    await settle()
    const r = set.children[0] as HTMLElement
    r.setAttribute('data-id', 'b')
    await settle()
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(decos(r, 'x')).toBe(1)
    expect(r.querySelector('[data-test-deco]')?.textContent).toBe('acc-b')
    expect(r.getAttribute('data-st-listing')).toBe('b')
  })

  it('a row re-rendered with the same id gets no duplicate decoration', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    observeRows(root, poe1Sel, store, [markEnhancer('x')], makeCtx())
    await settle()
    const r = set.children[0] as HTMLElement
    r.setAttribute('data-id', 'a')
    r.setAttribute('class', 'row again')
    await settle()
    expect(decos(r, 'x')).toBe(1)
  })

  it('a row inserted before its listing arrives is enhanced when the store receives it', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    observeRows(root, poe1Sel, store, [markEnhancer('x')], makeCtx())
    await settle()
    const r = set.children[0] as HTMLElement
    expect(decos(r, 'x')).toBe(0)
    store.put([listing('a')])
    raf.flushRaf()
    expect(decos(r, 'x')).toBe(1)
  })

  it('skips enhancers switched off in settings', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    const settings = { ...makeCtx()().settings }
    settings.enhancers = { ...settings.enhancers, pinnable: false }
    observeRows(root, poe1Sel, store, [markEnhancer('pinnable'), markEnhancer('tierBadges')], makeCtx({ settings }))
    await settle()
    expect(decos(set.children[0], 'pinnable')).toBe(0)
    expect(decos(set.children[0], 'tierBadges')).toBe(1)
  })

  it('stop() disconnects: later rows are ignored', async () => {
    const { root, set } = buildResults([])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    const stop = observeRows(root, poe1Sel, store, [markEnhancer('x')], makeCtx())
    await settle()
    stop()
    set.appendChild(row('a'))
    await settle()
    expect(decos(set.children[0], 'x')).toBe(0)
  })
})

describe('prepare gating and hygiene', () => {
  it('a never-resolving prepare on A does not block B; A applies after the 3s timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    const hung: Enhancer = { ...markEnhancer('hung'), prepare: () => new Promise(() => {}) }
    observeRows(root, poe1Sel, store, [hung, markEnhancer('ok')], makeCtx())
    await vi.advanceTimersByTimeAsync(0)
    raf.flushRaf()
    expect(decos(set.children[0], 'ok')).toBe(1)
    expect(decos(set.children[0], 'hung')).toBe(0)
    await vi.advanceTimersByTimeAsync(3100)
    raf.flushRaf()
    expect(decos(set.children[0], 'hung')).toBe(1)
    expect(decos(set.children[0], 'ok')).toBe(1)
    expect(featureHealth.getState().failures.hung).toContain('timed out')
    vi.useRealTimers()
  })

  it('a prepare that resolves after its timeout clears health and re-applies with the late data (I1)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    let data: string | null = null
    let finish: () => void = () => {}
    const slow: Enhancer = {
      name: 'slow',
      prepare: () =>
        new Promise<void>((r) => {
          finish = () => {
            data = 'rates'
            r()
          }
        }),
      apply(rowEl) {
        const s = rowEl.ownerDocument.createElement('span')
        s.setAttribute('data-test-deco', 'slow')
        s.textContent = data ?? 'none'
        rowEl.appendChild(s)
      },
      cleanup(rowEl) {
        for (const el of rowEl.querySelectorAll('[data-test-deco="slow"]')) el.remove()
      },
    }
    observeRows(root, poe1Sel, store, [slow], makeCtx())
    await vi.advanceTimersByTimeAsync(3100)
    raf.flushRaf()
    const deco = () => set.children[0].querySelector('[data-test-deco="slow"]')?.textContent
    expect(deco()).toBe('none')
    expect(featureHealth.getState().failures.slow).toContain('timed out')
    finish()
    await vi.advanceTimersByTimeAsync(0)
    raf.flushRaf()
    expect(deco()).toBe('rates')
    expect(decos(set.children[0], 'slow')).toBe(1)
    expect(featureHealth.getState().failures.slow).toBeUndefined()
    vi.useRealTimers()
  })

  it('a successful prepare clears an earlier failure of that feature', async () => {
    featureHealth.getState().report('x', new Error('old'))
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    observeRows(root, poe1Sel, store, [{ ...markEnhancer('x'), prepare: async () => {} }], makeCtx())
    await settle()
    expect(featureHealth.getState().failures.x).toBeUndefined()
  })

  it('a late prepare from a superseded token does not refresh', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    const finishers: Array<() => void> = []
    const cleanup = vi.fn()
    const e: Enhancer = {
      ...markEnhancer('s'),
      prepare: () => new Promise<void>((r) => void finishers.push(r)),
      cleanup,
    }
    const ro = createRowObserver(root, poe1Sel, store, [e], makeCtx())
    await vi.advanceTimersByTimeAsync(3100)
    raf.flushRaf()
    void ro.rePrepare()
    finishers[0]() // the first, timed-out prepare: its token is stale now
    await vi.advanceTimersByTimeAsync(0)
    raf.flushRaf()
    expect(cleanup).not.toHaveBeenCalled()
    expect(featureHealth.getState().failures.s).toContain('timed out')
    vi.useRealTimers()
  })

  it('a superseded prepare neither raises nor clears the health banner', async () => {
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    const pending: Array<{ ok: () => void; fail: (e: Error) => void }> = []
    const e: Enhancer = {
      ...markEnhancer('s'),
      prepare: () => new Promise<void>((ok, fail) => void pending.push({ ok, fail })),
    }
    const ro = createRowObserver(root, poe1Sel, store, [e], makeCtx())
    const second = ro.rePrepare()
    pending[0].fail(new Error('stale failure'))
    await tick()
    expect(featureHealth.getState().failures.s).toBeUndefined()

    featureHealth.getState().report('s', new Error('current failure'))
    const third = ro.rePrepare()
    pending[1].ok() // superseded by the third
    await second
    expect(featureHealth.getState().failures.s).toBe('current failure')
    pending[2].ok()
    await third
    expect(featureHealth.getState().failures.s).toBeUndefined()
  })

  it('does not decorate rows inside our own hosts', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a'), listing('z')])
    observeRows(root, poe1Sel, store, [markEnhancer('x')], makeCtx())
    await settle()
    const host = document.createElement('div')
    host.setAttribute('data-st-host', '')
    host.appendChild(row('z'))
    set.appendChild(host)
    await settle()
    expect(host.querySelectorAll('[data-test-deco]').length).toBe(0)
  })

  it('drops detached pending rows on the next put', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    const apply = vi.fn()
    observeRows(root, poe1Sel, store, [{ name: 'x', apply }], makeCtx())
    await settle()
    set.children[0].remove()
    store.put([listing('a')])
    raf.flushRaf()
    expect(apply).not.toHaveBeenCalled()
  })
})

describe('attribute observation', () => {
  it('a class change on a row does not invoke the mutation handler or schedule a flush', async () => {
    const Real = MutationObserver
    let calls = 0
    vi.stubGlobal(
      'MutationObserver',
      class extends Real {
        constructor(cb: MutationCallback) {
          super((r, o) => {
            calls++
            cb(r, o)
          })
        }
      },
    )
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    observeRows(root, poe1Sel, store, [markEnhancer('x')], makeCtx())
    await settle()
    expect(raf.pending()).toBe(0)
    calls = 0
    set.children[0].setAttribute('class', 'row hover')
    ;(set.children[0] as HTMLElement).style.color = 'red'
    await tick()
    expect(calls).toBe(0)
    expect(raf.pending()).toBe(0)
  })

  it('honours a swapped rowIdAttr after re-observing', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a'), listing('b')])
    let sel = poe1Sel
    const ctx = () => ({ ...makeCtx()(), selectors: sel })
    const ro = createRowObserver(root, poe1Sel, store, [markEnhancer('x')], ctx)
    await settle()
    sel = { ...poe1Sel, rowIdAttr: 'data-uid', resultRow: '.resultset > .row[data-uid]' }
    ro.refresh()
    const r = set.children[0] as HTMLElement
    r.setAttribute('data-uid', 'b')
    await tick()
    raf.flushRaf()
    expect(r.getAttribute('data-st-listing')).toBe('b')
    expect(decos(r, 'x')).toBe(1)
  })
})

describe('createRowObserver', () => {
  it('refresh() makes every processed row anew with the current ctx, and none is empty before that', async () => {
    const { root, set } = buildResults(['a', 'b'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put(['a', 'b'].map(listing))
    let q: unknown = 1
    const seen: unknown[] = []
    const e: Enhancer = {
      name: 'x',
      apply(r, l, ctx) {
        seen.push(ctx.searchQuery)
        markEnhancer('x').apply(r, l, ctx)
      },
      cleanup(r) {
        seen.push('clean')
        markEnhancer('x').cleanup?.(r)
      },
    }
    const ro = createRowObserver(root, poe1Sel, store, [e], () => ({ ...makeCtx()(), searchQuery: q }))
    await settle()
    q = 2
    ro.refresh()
    for (const r of set.children) expect(decos(r, 'x')).toBe(1)
    raf.flushRaf()
    for (const r of set.children) expect(decos(r, 'x')).toBe(1)
    // All are cleaned before the first one is made anew: some features look at several rows.
    expect(seen).toEqual([1, 1, 'clean', 'clean', 2, 2])
  })

  it('rePrepare() re-runs prepare for every enhancer then refreshes', async () => {
    const { root, set } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    store.put([listing('a')])
    const prepare = vi.fn()
    const e: Enhancer = { ...markEnhancer('x'), prepare }
    const ro = createRowObserver(root, poe1Sel, store, [e], makeCtx())
    await settle()
    expect(prepare).toHaveBeenCalledTimes(1)
    await ro.rePrepare()
    raf.flushRaf()
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(decos(set.children[0], 'x')).toBe(1)
  })

  it('rePrepare(names) re-runs only the named enhancers', async () => {
    const { root } = buildResults(['a'])
    document.body.appendChild(root)
    const store = new ListingStore()
    const pa = vi.fn()
    const pb = vi.fn()
    const ro = createRowObserver(
      root,
      poe1Sel,
      store,
      [
        { ...markEnhancer('a'), prepare: pa },
        { ...markEnhancer('b'), prepare: pb },
      ],
      makeCtx(),
    )
    await settle()
    await ro.rePrepare(['b'])
    expect(pa).toHaveBeenCalledTimes(1)
    expect(pb).toHaveBeenCalledTimes(2)
  })
})
