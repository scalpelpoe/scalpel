// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import bundled from '../../data/selectors.json'
import { createHistoryStore } from '../history/store'
import { ListingStore } from '../listings/store'
import { createPinsStore } from '../pins/store'
import { createSettingsStore } from '../settings/store'
import type { FromScalpelState, MountSidebar } from '../sidebar/contract'
import { RAIL_WIDTH } from '../sidebar/layout'
import { createLayoutState } from '../sidebar/layout-state'
import type { SelectorTable } from '../site/selectors'
import { createMemoryStorage } from '../storage/memory-kv'
import { featureHealth } from './health'
import { SIDEBAR_HOST_ID, type SidebarController, startSidebar } from './sidebar-host'
import { listing } from './test-helpers'

async function setup(collapsed: boolean, load: () => Promise<MountSidebar>, scrollbarRoom?: number) {
  const mem = createMemoryStorage()
  const settings = createSettingsStore({ kv: mem.kv, hub: mem.hub })
  await settings.hydrate()
  settings.getState().update({ sidebarSide: 'right', sidebarWidth: 360 })
  const layout = createLayoutState(settings)
  if (!collapsed) layout.getState().set({ collapsed: false })
  const listings = new ListingStore()
  const ctl = startSidebar({
    win: window,
    settings,
    history: createHistoryStore({ ...mem, send: async () => null }),
    pins: createPinsStore({ kv: mem.kv, hub: mem.hub }),
    layout,
    health: featureHealth,
    search: { get: () => null, onChange: () => () => {} },
    listings,
    showListing: () => {},
    fromScalpel: createStore<FromScalpelState>(() => ({ handoff: null, dismiss: () => {} })),
    onRoute: () => () => {},
    selectors: () => bundled as SelectorTable,
    load,
    scrollbarRoom,
  })
  return { settings, layout, listings, ctl }
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const host = () => document.getElementById(SIDEBAR_HOST_ID) as HTMLElement
const root = () => host().shadowRoot as ShadowRoot

let ctl: SidebarController | null = null
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
})
afterEach(() => {
  ctl?.stop()
  ctl = null
  vi.unstubAllGlobals()
  featureHealth.setState({ failures: {} })
})

const logoButton = () => root().querySelector('.st-rail-logo') as HTMLButtonElement
const navButton = (page: string) => root().querySelector(`.st-rail-btn[data-page="${page}"]`) as HTMLButtonElement
const panel = () => root().querySelector('.st-panel') as HTMLElement

/** A stand-in bundle: renders a marker into the panel slot, like mountSidebar does. */
function fakeBundle() {
  const unmount = vi.fn()
  const mountFn = vi.fn<MountSidebar>((h) => {
    const el = h.win.document.createElement('div')
    el.className = 'fake-panel'
    el.textContent = 'panel'
    h.container.appendChild(el)
    return () => {
      unmount()
      el.remove()
    }
  })
  return { unmount, mountFn, load: vi.fn(async () => mountFn) }
}

describe('startSidebar', () => {
  it('collapsed (the default): the plain-DOM rail renders, reserves its width, and React is not loaded', async () => {
    const { load } = fakeBundle()
    const s = await setup(true, load)
    ctl = s.ctl
    await flush()
    expect(load).not.toHaveBeenCalled()
    expect(root().querySelectorAll('.st-rail-btn')).toHaveLength(6)
    expect(navButton('bookmarks').getAttribute('aria-expanded')).toBe('false')
    expect(panel().hidden).toBe(true)
    expect(document.body.style.marginRight).toBe(`${RAIL_WIDTH}px`)
    expect(host().style.width).toBe(`${RAIL_WIDTH}px`)
  })

  it('clicking a page button renders the panel and sets the page margin to the width', async () => {
    const { load, mountFn, unmount } = fakeBundle()
    const s = await setup(true, load)
    ctl = s.ctl
    navButton('bookmarks').click()
    await flush()
    expect(load).toHaveBeenCalledOnce()
    expect(mountFn).toHaveBeenCalledOnce()
    expect(mountFn.mock.calls[0][0].root).toBe(root())
    expect(mountFn.mock.calls[0][0].container).toBe(panel())
    expect(panel().hidden).toBe(false)
    expect(panel().querySelector('.fake-panel')?.textContent).toBe('panel')
    expect(document.body.style.marginRight).toBe('360px')
    expect(host().style.width).toBe('360px')
    expect(navButton('bookmarks').getAttribute('aria-expanded')).toBe('true')
    expect(navButton('bookmarks').getAttribute('aria-current')).toBe('page')
    // Open/closed is this tab's own state (R32): nothing persists.
    expect('sidebarCollapsed' in s.settings.getState().settings).toBe(false)

    // The open page's button closes it. That restores the rail margin and keeps React mounted (no reload on reopen).
    navButton('bookmarks').click()
    await flush()
    expect(panel().hidden).toBe(true)
    expect(document.body.style.marginRight).toBe(`${RAIL_WIDTH}px`)
    expect(navButton('bookmarks').hasAttribute('aria-current')).toBe(false)
    navButton('bookmarks').click()
    await flush()
    expect(load).toHaveBeenCalledOnce()
    ctl.stop()
    ctl = null
    expect(unmount).toHaveBeenCalledOnce()
  })

  it('puts a ring on the Sellers button while the page has something new', async () => {
    const s = await setup(true, fakeBundle().load)
    ctl = s.ctl
    const plain = navButton('sellers').title
    s.listings.put(['a', 'b'].map((id) => ({ ...listing(id), seller: { account: 'x', character: null } })))
    expect(navButton('sellers').hasAttribute('data-cue')).toBe(true)
    expect(navButton('sellers').title).not.toBe(plain)
    navButton('sellers').click()
    expect(navButton('sellers').hasAttribute('data-cue')).toBe(false)
    expect(navButton('sellers').title).toBe(plain)
  })

  it('a rail page button opens the sidebar on that page', async () => {
    const { load } = fakeBundle()
    const s = await setup(true, load)
    ctl = s.ctl
    navButton('history').click()
    await flush()
    expect(s.layout.getState()).toMatchObject({ collapsed: false, page: 'history' })
    expect(navButton('history').getAttribute('aria-current')).toBe('page')
    expect(navButton('bookmarks').hasAttribute('aria-current')).toBe(false)
    expect(document.body.style.marginRight).toBe('360px')
  })

  it('the open page button closes the sidebar; another one only switches the page', async () => {
    const { load } = fakeBundle()
    const s = await setup(true, load)
    ctl = s.ctl
    navButton('history').click()
    navButton('settings').click()
    expect(s.layout.getState()).toMatchObject({ collapsed: false, page: 'settings' })
    navButton('settings').click()
    expect(s.layout.getState()).toMatchObject({ collapsed: true, page: 'settings' })
    navButton('settings').click()
    expect(s.layout.getState().collapsed).toBe(false)
  })

  it('the logo opens About, and closes it again', async () => {
    const { load } = fakeBundle()
    const s = await setup(true, load)
    ctl = s.ctl
    expect(logoButton().getAttribute('aria-label')).toBe('About')
    logoButton().click()
    expect(s.layout.getState()).toMatchObject({ collapsed: false, page: 'about' })
    logoButton().click()
    expect(s.layout.getState().collapsed).toBe(true)
  })

  it('open at start: loads immediately and docks on the chosen side', async () => {
    const { load } = fakeBundle()
    const s = await setup(false, load)
    ctl = s.ctl
    await flush()
    expect(load).toHaveBeenCalledOnce()
    s.layout.getState().set({ side: 'left' })
    await flush()
    expect(document.body.style.marginLeft).toBe('360px')
    expect(document.body.style.marginRight).toBe('')
    expect(host().style.left).toBe('0px')
    expect((root().querySelector('.st-shell') as HTMLElement).dataset.side).toBe('left')
  })

  it('a failed load reports health, keeps the rail usable, and retries on the next expand', async () => {
    let fail = true
    const { mountFn } = fakeBundle()
    const s = await setup(false, async () => {
      if (fail) throw new Error('blocked')
      return mountFn
    })
    ctl = s.ctl
    await flush()
    expect(featureHealth.getState().failures.sidebar).toBe('blocked')
    expect(s.layout.getState().collapsed).toBe(true)
    expect(document.body.style.marginRight).toBe(`${RAIL_WIDTH}px`)
    expect(logoButton().hasAttribute('data-failed')).toBe(true)
    expect(logoButton().title).toContain('blocked')
    fail = false
    navButton('bookmarks').click()
    await flush()
    expect(mountFn).toHaveBeenCalledOnce()
    expect(logoButton().hasAttribute('data-failed')).toBe(false)
    expect(featureHealth.getState().failures.sidebar).toBeUndefined()
    expect(document.body.style.marginRight).toBe('360px')
  })

  it('page switches do not reflow the page', async () => {
    const { load } = fakeBundle()
    const s = await setup(false, load)
    ctl = s.ctl
    await flush()
    const raf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    s.layout.getState().set({ page: 'about' })
    expect(raf).not.toHaveBeenCalled()
  })

  it('collapsed state is per tab; side and width reach every tab (R32)', async () => {
    const { load } = fakeBundle()
    const s = await setup(true, load)
    ctl = s.ctl
    const otherTab = createLayoutState(s.settings)
    expect(otherTab.getState().collapsed).toBe(true)
    navButton('bookmarks').click()
    await flush()
    expect(s.layout.getState().collapsed).toBe(false)
    expect(otherTab.getState().collapsed).toBe(true)
    s.layout.getState().set({ side: 'left', width: 420 })
    await flush()
    expect(otherTab.getState()).toMatchObject({ side: 'left', width: 420, collapsed: true })
  })

  it('leaves room for an overlay scrollbar on the right only', async () => {
    const s = await setup(true, async () => () => () => {}, 12)
    ctl = s.ctl
    expect(host().style.width).toBe(`${RAIL_WIDTH + 12}px`)
    expect(document.body.style.marginRight).toBe(`${RAIL_WIDTH + 12}px`)
    expect(host().style.getPropertyValue('--st-scrollbar-room')).toBe('12px')

    s.layout.getState().set({ side: 'left' })
    await flush()
    expect(host().style.width).toBe(`${RAIL_WIDTH}px`)
    expect(document.body.style.marginLeft).toBe(`${RAIL_WIDTH}px`)
    expect(host().style.getPropertyValue('--st-scrollbar-room')).toBe('0px')
  })

  it('stop() removes the host and restores the page', async () => {
    const s = await setup(true, async () => () => () => {})
    s.ctl.stop()
    expect(document.getElementById(SIDEBAR_HOST_ID)).toBeNull()
    expect(document.body.hasAttribute('style')).toBe(false)
  })
})
