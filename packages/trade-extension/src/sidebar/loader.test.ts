import { describe, expect, it, vi } from 'vitest'
import { SIDEBAR_GLOBAL } from './contract'
import { injectSidebar, isLoadSidebar, requestSidebar } from './loader'

describe('injectSidebar (background)', () => {
  it('injects sidebar.js into the asking tab and frame', async () => {
    const executeScript = vi.fn(async () => [])
    expect(await injectSidebar({ executeScript }, { tab: { id: 7 }, frameId: 3 })).toEqual({ ok: true })
    expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 7, frameIds: [3] }, files: ['sidebar.js'] })
  })

  it('reports a failed injection instead of throwing', async () => {
    const executeScript = vi.fn(async () => {
      throw new Error('Cannot access contents of the page')
    })
    expect(await injectSidebar({ executeScript }, { tab: { id: 7 }, frameId: 0 })).toEqual({
      ok: false,
      error: 'Cannot access contents of the page',
    })
  })

  it('refuses senders without a tab (popup, other extension pages)', async () => {
    const executeScript = vi.fn()
    expect(await injectSidebar({ executeScript }, {})).toMatchObject({ ok: false })
    expect(executeScript).not.toHaveBeenCalled()
  })

  it('recognizes the message', () => {
    expect(isLoadSidebar({ type: 'loadSidebar' })).toBe(true)
    expect(isLoadSidebar({ type: 'getRates' })).toBe(false)
    expect(isLoadSidebar(null)).toBe(false)
  })
})

describe('requestSidebar (content)', () => {
  const mount = () => () => {}

  it('asks the background, then reads the mount function the bundle registered', async () => {
    const scope: Record<string, unknown> = {}
    const send = vi.fn(async () => {
      scope[SIDEBAR_GLOBAL] = mount
      return { ok: true }
    })
    expect(await requestSidebar(send, scope)).toBe(mount)
    expect(send).toHaveBeenCalledWith({ type: 'loadSidebar' })
  })

  it('does not inject twice', async () => {
    const send = vi.fn()
    expect(await requestSidebar(send, { [SIDEBAR_GLOBAL]: mount })).toBe(mount)
    expect(send).not.toHaveBeenCalled()
  })

  it('rejects with the background error, a missing reply, or a bundle that did not register', async () => {
    await expect(requestSidebar(async () => ({ ok: false, error: 'blocked' }), {})).rejects.toThrow('blocked')
    await expect(requestSidebar(async () => undefined, {})).rejects.toThrow('no reply')
    await expect(requestSidebar(async () => ({ ok: true }), {})).rejects.toThrow('did not register')
  })
})
