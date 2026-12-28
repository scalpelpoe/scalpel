// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createCorrections } from '../background/corrections'
import { createMessageHandler, type HandlerDeps } from '../background/handler'
import type { ItemModsRequest } from '../background/mod-pools'
import type { ModPools } from '../mod-pools/types'
import { startStatBox } from '../page/stat-box'
import { mountSite, type Options, type Persistent } from '../page/test-helpers'
import { createMemoryStorage } from '../storage/memory-kv'
import { TAP_SOURCE } from '../tap/messages'
import { featureHealth } from './health'
import { type ItemModsView, startItemMods } from './item-mods'
import { startItemModsLearn } from './item-mods-learn'
import { tick } from './test-helpers'

/** The page script and the content script in one page, talking through real message events. */

const HIDE: Record<string, string[]> = {
  jewel: ['pseudo.life', 'explicit.mana'],
  'accessory.ring': ['explicit.armour'],
}

let on: boolean
let view: ItemModsView | undefined
let site: ReturnType<typeof mountSite>
/** The unknown stats the data can take; negative: the background itself says it is behind. */
let spare: number
let mods: ReturnType<typeof startItemMods>
let stopPage: () => void

const ids = () => (site.options() as Options).flatMap((group) => group.entries.map((entry) => entry.id))
const ALL = ['pseudo.life', 'explicit.mana', 'explicit.armour']
const category = (option: string) => (p: Persistent) => {
  p.filters = { type_filters: { filters: { category: { option } } } }
}
/** Time for messages to go back and forth. */
const settle = async () => {
  for (let i = 0; i < 6; i++) await tick()
}

beforeEach(async () => {
  on = false
  view = undefined
  spare = 300
  // jsdom's own postMessage events have no source.
  vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
    setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data, source: window })), 0)
  })
  stopPage = startStatBox(window)
  site = mountSite()
  mods = startItemMods(window, {
    on: () => on,
    game: () => 'poe1',
    request: async ({ item }: ItemModsRequest) => {
      if (!item.category) return { status: 'no-item' }
      if (spare < 0) return { status: 'behind' }
      return { status: 'filtered', label: item.category, hide: HIDE[item.category], keep: [], spare }
    },
    render: (next) => {
      view = next
    },
  })
  await settle()
})
afterEach(async () => {
  mods.stop()
  stopPage()
  await settle()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  featureHealth.setState({ failures: {} })
})

it('filters the open box after a flip, follows the item, and ends when the box closes', async () => {
  site.change(category('jewel'))
  site.open()
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toMatchObject({ open: site.els[0], state: 'off', asked: false })

  mods.flip()
  await settle()
  expect(ids()).toEqual(['explicit.armour'])
  expect(view).toEqual({ open: site.els[0], state: 'filtered', label: 'jewel', rarity: null, asked: true })

  site.change(category('accessory.ring'))
  expect(ids()).toEqual(ALL)
  await settle()
  expect(ids()).toEqual(['pseudo.life', 'explicit.mana'])
  expect(view).toEqual({ open: site.els[0], state: 'filtered', label: 'accessory.ring', rarity: null, asked: true })

  site.input().blur()
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toEqual({ open: null, state: 'off', label: '', rarity: null, asked: false })

  site.open()
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toMatchObject({ open: site.els[0], state: 'off', asked: false })
})

it('with the setting on, filters every time the box opens', async () => {
  on = true
  site.change(category('jewel'))
  await settle()
  for (let i = 0; i < 2; i++) {
    site.open()
    await settle()
    expect(ids()).toEqual(['explicit.armour'])
    expect(view).toMatchObject({ open: site.els[0], state: 'filtered' })
    site.input().blur()
    await settle()
    expect(view).toMatchObject({ open: null, state: 'off' })
  }
})

it.each([
  ['the page script', 0],
  ['the background', -1],
])('keeps the full list and says behind when %s finds the data behind', async (_, left) => {
  on = true
  spare = left
  site.change(category('jewel'))
  site.open()
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toMatchObject({ open: site.els[0], state: 'behind', label: '' })
  site.input().blur()
  await settle()
  expect(view?.open).toBeNull()
})

it('never says filtered when the list could not be swapped', async () => {
  on = true
  site.components[0].props.options = { Explicit: [] }
  site.change(category('jewel'))
  site.open()
  await settle()
  expect(view).toMatchObject({ open: site.els[0], state: 'unavailable', label: '' })
})

it('says filtered again when the site takes the focused box away and puts it back', async () => {
  on = true
  site.change(category('jewel'))
  site.open()
  await settle()
  const [box] = site.els
  const parent = box.parentElement as HTMLElement
  box.remove()
  mods.settingsChanged()
  expect(view).toMatchObject({ open: null, state: 'off' })
  parent.append(box)
  site.open()
  await settle()
  expect(ids()).toEqual(['explicit.armour'])
  expect(view).toMatchObject({ open: box, state: 'filtered', label: 'jewel' })
})

it('stops saying filtered when the item can no longer be read', async () => {
  on = true
  site.change(category('jewel'))
  site.open()
  await settle()
  expect(view?.state).toBe('filtered')
  site.state.persistent = null as unknown as Persistent
  site.change(() => {})
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toMatchObject({ open: site.els[0], state: 'off' })
})

it('stops saying filtered when the item is one it cannot use', async () => {
  on = true
  site.change(category('jewel'))
  site.open()
  await settle()
  site.change((p) => {
    p.name = 'x'.repeat(10_000)
  })
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toMatchObject({ open: site.els[0], state: 'off' })
})

it('shows a hidden stat in the open box once a listing with it has gone by', async () => {
  // Sets are delta-encoded: the ring has life and mana.
  const file: ModPools = {
    schemaVersion: 1,
    ids: ['explicit.armour', 'explicit.mana', 'pseudo.life'],
    unexplained: [],
    sets: [[], [1, 1]],
    bases: { 'Iron Ring': ['accessory.ring', 1, 0] },
    uniques: {},
    categories: { 'accessory.ring': { label: 'Ring', leaves: ['accessory.ring'] } },
    unmatched: 0,
  }
  const pools = { get: async () => file }
  const corrections = createCorrections({ kv: createMemoryStorage().kv, pools, now: () => Date.now() })
  const handle = createMessageHandler({ runtimeId: 'us', modPools: pools, corrections } as unknown as HandlerDeps)
  const send = (m: unknown) =>
    new Promise<unknown>((resolve) => {
      handle(m, { id: 'us', url: 'https://www.pathofexile.com/trade' }, resolve)
    })
  vi.spyOn(console, 'info').mockImplementation(() => {})

  mods.stop()
  on = true
  const states: string[] = []
  mods = startItemMods(window, {
    on: () => on,
    game: () => 'poe1',
    request: send,
    render: (next) => {
      view = next
      states.push(next.state)
    },
  })
  const stopLearn = startItemModsLearn(window, {
    active: () => true,
    where: () => ({ game: 'poe1', league: 'Covens', basePath: '/trade' }),
    send,
    learned: mods.refresh,
  })
  site.change(category('accessory.ring'))
  site.open()
  await settle()
  expect(ids()).toEqual(['pseudo.life', 'explicit.mana'])

  states.length = 0
  vi.mocked(window.postMessage).mockClear()
  const item = { baseType: 'Iron Ring', rarity: 'Rare', explicitMods: [{ hash: 'stat.explicit.armour' }] }
  window.postMessage(
    { source: TAP_SOURCE, kind: 'fetch', url: '/api/trade/fetch/a', response: { result: [{ id: 'a', item }] } },
    '*',
  )
  await settle()
  expect(ids()).toEqual(ALL)
  expect(view).toMatchObject({ open: site.els[0], state: 'filtered', label: 'Ring' })
  // Never back to the site's own list on the way.
  expect(states.every((state) => state === 'filtered')).toBe(true)
  const posted = vi.mocked(window.postMessage).mock.calls.map(([m]) => m as { kind: string; hide?: unknown })
  expect(posted.filter((m) => m.kind === 'stat-hide').map((m) => m.hide)).toEqual([[]])
  expect(posted.filter((m) => m.kind === 'stat-list')).toEqual([])
  stopLearn()
})
