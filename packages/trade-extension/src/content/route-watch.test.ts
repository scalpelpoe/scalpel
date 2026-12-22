// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForElement } from './mount'
import { watchRoute } from './route-watch'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('watchRoute', () => {
  it('fires for pushState, replaceState and popstate, and restores history on stop', () => {
    const orig = history.pushState
    const cb = vi.fn()
    const stop = watchRoute(window, cb)
    history.pushState({}, '', '/a')
    history.replaceState({}, '', '/b')
    expect(cb).toHaveBeenCalledTimes(2)
    history.pushState({}, '', '/c')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(cb).toHaveBeenCalledTimes(3) // same url deduped
    stop()
    expect(history.pushState).toBe(orig)
    history.pushState({}, '', '/d')
    expect(cb).toHaveBeenCalledTimes(3)
  })

  it('notices URL changes made outside our patched history (isolated world) by polling', async () => {
    const cb = vi.fn()
    const stop = watchRoute(window, cb)
    // simulate the page's own pushState bypassing our wrapper
    Object.getPrototypeOf(history).pushState.call(history, {}, '', '/zzz')
    await vi.advanceTimersByTimeAsync(1000)
    expect(cb).toHaveBeenCalledWith(expect.stringContaining('/zzz'))
    stop()
  })
})

describe('waitForElement', () => {
  it('resolves immediately, accepts selector lists, and rejects on abort', async () => {
    document.body.innerHTML = '<div class="trade__main"></div>'
    const ac = new AbortController()
    const el = await waitForElement(document, '#nope, .trade__main', ac.signal)
    expect(el.className).toBe('trade__main')
    const p = waitForElement(document, '#never', ac.signal)
    ac.abort()
    await expect(p).rejects.toThrow()
  })
})
