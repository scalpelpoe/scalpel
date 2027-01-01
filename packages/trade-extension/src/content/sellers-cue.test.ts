import { describe, expect, it, vi } from 'vitest'
import { ListingStore } from '../listings/store'
import { createSettingsStore } from '../settings/store'
import { createLayoutState } from '../sidebar/layout-state'
import { createMemoryStorage } from '../storage/memory-kv'
import { watchSellers } from './sellers-cue'
import { listing } from './test-helpers'

const by = (account: string, ...ids: string[]) =>
  ids.map((id) => ({ ...listing(id), seller: { account, character: null } }))

function setup() {
  const mem = createMemoryStorage()
  const layout = createLayoutState(createSettingsStore({ kv: mem.kv, hub: mem.hub }))
  const store = new ListingStore()
  const cue = vi.fn()
  const off = watchSellers(store, layout, cue)
  return { layout: layout.getState().set, store, cue, off }
}

describe('watchSellers', () => {
  it('turns on once, with the first seller that has two listings', () => {
    const { store, cue } = setup()
    store.put([...by('a', '1'), ...by('b', '2')])
    expect(cue).not.toHaveBeenCalled()
    store.put(by('a', '3'))
    store.put(by('b', '4'))
    expect(cue.mock.calls).toEqual([[true]])
  })

  it('turns off when the page opens, and stays off until the next search', () => {
    const { layout, store, cue } = setup()
    store.put(by('a', '1', '2'))
    layout({ collapsed: false, page: 'history' })
    expect(cue).toHaveBeenLastCalledWith(true)
    layout({ page: 'sellers' })
    expect(cue).toHaveBeenLastCalledWith(false)
    layout({ collapsed: true })
    store.put(by('b', '3', '4'))
    expect(cue).toHaveBeenCalledTimes(2)
    store.retainOnly([])
    store.put(by('a', '5', '6'))
    expect(cue).toHaveBeenLastCalledWith(true)
  })

  it('never turns on for what the open page already shows', () => {
    const { layout, store, cue } = setup()
    layout({ collapsed: false, page: 'sellers' })
    store.put(by('a', '1', '2'))
    layout({ collapsed: true })
    expect(cue).not.toHaveBeenCalled()
  })

  it('turns off when a new search takes the listings away, and stops listening', () => {
    const { store, cue, off } = setup()
    store.put(by('a', '1', '2'))
    store.retainOnly([])
    expect(cue).toHaveBeenLastCalledWith(false)
    off()
    store.put(by('a', '3', '4'))
    expect(cue).toHaveBeenCalledTimes(2)
  })
})
