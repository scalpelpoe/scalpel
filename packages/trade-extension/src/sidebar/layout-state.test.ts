// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createSettingsStore } from '../settings/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { createLayoutState, LAYOUT_SESSION_KEY } from './layout-state'

const make = (session?: Storage) => {
  const { kv, hub } = createMemoryStorage()
  return createLayoutState(createSettingsStore({ kv, hub }), session)
}

beforeEach(() => sessionStorage.clear())

describe('per-tab layout', () => {
  it('starts collapsed on Bookmarks', () => {
    expect(make(sessionStorage).getState()).toMatchObject({ collapsed: true, page: 'bookmarks', openFolders: [] })
  })

  it('the next page load in the tab picks up where the last one was', () => {
    make(sessionStorage)
      .getState()
      .set({ collapsed: false, page: 'history', openFolders: ['a', 'b'], openSections: ['appearance'] })
    expect(make(sessionStorage).getState()).toMatchObject({
      collapsed: false,
      page: 'history',
      openFolders: ['a', 'b'],
      openSections: ['appearance'],
    })
  })

  it('ignores anything malformed', () => {
    for (const raw of ['{nope', 'null', '7', '{"collapsed":"no","page":"evil","openFolders":"x","openSections":"x"}']) {
      sessionStorage.setItem(LAYOUT_SESSION_KEY, raw)
      expect(make(sessionStorage).getState()).toMatchObject({
        collapsed: true,
        page: 'bookmarks',
        openFolders: [],
        openSections: [],
      })
    }
    sessionStorage.setItem(
      LAYOUT_SESSION_KEY,
      '{"collapsed":false,"openFolders":["a",1,null],"openSections":["appearance",1,null]}',
    )
    expect(make(sessionStorage).getState()).toMatchObject({
      collapsed: false,
      page: 'bookmarks',
      openFolders: ['a'],
      openSections: ['appearance'],
    })
  })

  it('still works when session storage throws', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
    } as unknown as Storage
    const layout = make(blocked)
    layout.getState().set({ collapsed: false })
    expect(layout.getState().collapsed).toBe(false)
  })
})
