// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemModsRequest } from '../background/mod-pools'
import type { ItemModsReply, ItemRef } from '../mod-pools/resolve'
import type { Game } from '../site/location'
import { TAP_SOURCE } from '../tap/messages'
import { featureHealth } from './health'
import { type ItemModsView, startItemMods } from './item-mods'
import { tick } from './test-helpers'

const noItem: ItemRef = { name: null, type: null, category: null, rarity: null }
const jewel: ItemRef = { ...noItem, category: 'jewel' }
const ring: ItemRef = { ...noItem, category: 'accessory.ring' }
const HIDE = ['explicit.stat_1', 'explicit.stat_2']
const KEEP = ['explicit.stat_3']
const filtered = (label: string, hide = HIDE): ItemModsReply => ({
  status: 'filtered',
  label,
  hide,
  keep: KEEP,
  spare: 5,
})

let on: boolean
let game: Game | null
let request: ReturnType<typeof vi.fn<(m: ItemModsRequest) => Promise<unknown>>>
let views: ItemModsView[]
/** What went to the page script. */
let posted: Array<Record<string, unknown>>
let mods: ReturnType<typeof startItemMods>

function start() {
  mods = startItemMods(window, { on: () => on, game: () => game, request, render: (view) => views.push(view) })
}

/** The page script speaking. jsdom's own postMessage events have no source. */
function fromPage(data: Record<string, unknown>, source: Window | null = window) {
  window.dispatchEvent(new MessageEvent('message', { source, data: { source: TAP_SOURCE, ...data } }))
}
const pick = (item: unknown) => fromPage({ kind: 'item', item })
/** An item message, and the time for its answer. */
async function select(item: ItemRef) {
  pick(item)
  await tick()
}

/** The page script's word on whether the list of the open box is swapped. */
const listed = (filtered: unknown, behind: unknown = false) => fromPage({ kind: 'stat-list', filtered, behind })

const boxes = () => [...document.querySelectorAll<HTMLElement>('.multiselect')]
const input = (i = 0) => boxes()[i].querySelector('input') as HTMLInputElement
const open = (i = 0) => input(i).focus()
const close = () => (document.activeElement as HTMLElement).blur()

const view = () => views.at(-1)
const hides = () => posted.filter((m) => m.kind === 'stat-hide')
const lastHide = () => hides().at(-1)
const asks = () => posted.filter((m) => m.kind === 'item?').length
const hideMessage = (item: ItemRef, hide: string[] | null) => ({
  source: TAP_SOURCE,
  kind: 'stat-hide',
  item,
  hide,
  ...(hide && { keep: KEEP, spare: 5 }),
})
const failure = () => featureHealth.getState().failures.itemMods

/** Requests that wait until the test answers them. */
function holdRequests() {
  const waiting: Array<(reply: unknown) => void> = []
  request.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)))
  return async (i: number, reply: unknown) => {
    waiting[i](reply)
    await tick()
  }
}

beforeEach(() => {
  on = false
  game = 'poe1'
  request = vi.fn(async (m: ItemModsRequest): Promise<unknown> => filtered(m.item.category ?? 'none'))
  views = []
  posted = []
  vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => void posted.push(m as Record<string, unknown>))
  const box = '<div class="multiselect filter-select-mutate"><input class="multiselect__input"><button>x</button></div>'
  document.body.innerHTML = box + box
  start()
})
afterEach(() => {
  mods.stop()
  vi.restoreAllMocks()
  featureHealth.setState({ failures: {} })
})

describe('on and off', () => {
  it('sends no request and hides nothing while the setting is off', async () => {
    await select(jewel)
    open()
    await tick()
    close()
    expect(request).not.toHaveBeenCalled()
    expect(hides()).toEqual([hideMessage(jewel, null)])
    expect(views.map((v) => v.state)).toEqual(['off', 'off'])
  })

  it('filters by the item with the setting on', async () => {
    on = true
    await select(jewel)
    expect(request).toHaveBeenCalledExactlyOnceWith({ type: 'itemMods', game: 'poe1', item: jewel })
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
    open()
    expect(view()).toEqual({ open: boxes()[0], state: 'off', label: '', rarity: null, asked: false })
    listed(true)
    expect(view()).toEqual({ open: boxes()[0], state: 'filtered', label: 'jewel', rarity: null, asked: false })
  })

  it('a flip turns it on until the box closes', async () => {
    await select(jewel)
    open()
    mods.flip()
    expect(view()).toEqual({ open: boxes()[0], state: 'off', label: '', rarity: null, asked: true })
    await tick()
    expect(lastHide()?.hide).toEqual(HIDE)
    listed(true)
    expect(view()).toEqual({ open: boxes()[0], state: 'filtered', label: 'jewel', rarity: null, asked: true })
    close()
    expect(view()).toEqual({ open: null, state: 'off', label: '', rarity: null, asked: false })
    expect(lastHide()?.hide).toBeNull()
  })

  it('a flip with the setting on turns it off until the box closes', async () => {
    on = true
    await select(jewel)
    open()
    mods.flip()
    expect(view()).toMatchObject({ state: 'off', asked: true })
    expect(lastHide()?.hide).toBeNull()
    close()
    expect(view()).toMatchObject({ open: null, state: 'off', asked: false })
    expect(lastHide()?.hide).toEqual(HIDE)
  })

  it('showAll turns it off until the box closes, after a flip too', async () => {
    await select(jewel)
    open()
    mods.flip()
    await tick()
    mods.showAll()
    expect(view()).toMatchObject({ state: 'off', asked: true })
    expect(lastHide()?.hide).toBeNull()
    mods.showAll()
    expect(view()?.state).toBe('off')
  })

  it('a flip does nothing with no box open', async () => {
    await select(jewel)
    mods.flip()
    await tick()
    expect(request).not.toHaveBeenCalled()
    expect(views).toEqual([])
  })

  it('moving the focus inside the box keeps the flip', async () => {
    await select(jewel)
    open()
    mods.flip()
    await tick()
    listed(true)
    boxes()[0].querySelector('button')?.focus()
    open()
    expect(view()).toMatchObject({ open: boxes()[0], state: 'filtered', asked: true })
  })

  it('going straight to another box ends the flip', async () => {
    await select(jewel)
    open()
    mods.flip()
    await tick()
    open(1)
    expect(view()).toEqual({ open: boxes()[1], state: 'off', label: '', rarity: null, asked: false })
    expect(lastHide()?.hide).toBeNull()
  })

  it('a flip ends with a box that the site took away', async () => {
    await select(jewel)
    open()
    mods.flip()
    await tick()
    boxes()[0].remove()
    await select(ring)
    expect(request).toHaveBeenCalledOnce()
    expect(view()).toEqual({ open: null, state: 'off', label: '', rarity: null, asked: false })
  })

  // The site drops the focus while the window loses it, and then the browser sends no `focusout`.
  it('the box closes when the user goes to another window', async () => {
    on = true
    await select(jewel)
    open()
    listed(true)
    expect(view()).toMatchObject({ open: boxes()[0], state: 'filtered' })
    input().dispatchEvent(new FocusEvent('blur'))
    expect(view()?.open).toBeNull()
  })

  it('sees a box that was open before the start', () => {
    mods.stop()
    open()
    start()
    expect(view()?.open).toBe(boxes()[0])
  })

  it('a changed setting applies to the open box, unless it was flipped', async () => {
    await select(jewel)
    open()
    on = true
    mods.settingsChanged()
    await tick()
    listed(true)
    expect(view()).toMatchObject({ state: 'filtered', asked: false })
    mods.flip()
    on = false
    mods.settingsChanged()
    on = true
    mods.settingsChanged()
    expect(view()).toMatchObject({ state: 'off', asked: true })
  })

  it('renders only when the view changes', async () => {
    on = true
    await select(jewel)
    open()
    await tick()
    const count = views.length
    mods.settingsChanged()
    await select(jewel)
    expect(views).toHaveLength(count)
  })

  it('a render that throws stops nothing', async () => {
    mods.stop()
    on = true
    mods = startItemMods(window, {
      on: () => on,
      game: () => game,
      request,
      render: () => {
        throw new Error('no chip')
      },
    })
    await select(jewel)
    expect(() => mods.settingsChanged()).not.toThrow()
    expect(lastHide()?.hide).toEqual(HIDE)
  })
})

describe('items', () => {
  it('asks the page for the item on start', () => {
    expect(posted).toEqual([{ source: TAP_SOURCE, kind: 'item?' }])
  })

  it('ignores forged and malformed messages', async () => {
    on = true
    pick({ ...jewel, name: 'x'.repeat(10_000) })
    pick({ ...jewel, name: 1 })
    pick({ category: 'jewel' })
    pick(null)
    fromPage({ kind: 'item', item: jewel }, null)
    fromPage({ source: 'other', kind: 'item', item: jewel })
    window.dispatchEvent(new MessageEvent('message', { source: window, data: null }))
    await tick()
    expect(request).not.toHaveBeenCalled()
    expect(hides()).toEqual([])
  })

  it('an item it cannot use clears the one before', async () => {
    on = true
    await select(jewel)
    open()
    listed(true)
    await select({ ...jewel, name: 'x'.repeat(10_000) })
    expect(view()).toEqual({ open: boxes()[0], state: 'off', label: '', rarity: null, asked: false })
    mods.settingsChanged()
    expect(request).toHaveBeenCalledOnce()
    await select(jewel)
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
  })

  it('passes on only the four known fields', async () => {
    on = true
    pick({ ...jewel, extra: 'x' })
    await tick()
    expect(request.mock.calls[0][0].item).toEqual(jewel)
    expect(lastHide()?.item).toEqual(jewel)
  })

  it('drops a late reply for the old item, but keeps it for later', async () => {
    on = true
    const answer = holdRequests()
    await select(jewel)
    await select(ring)
    open()
    await answer(0, filtered('jewel', ['old']))
    listed(true)
    expect(hides().some((m) => m.hide !== null)).toBe(false)
    expect(view()).toEqual({ open: boxes()[0], state: 'off', label: '', rarity: null, asked: false })
    listed(false)
    await answer(1, filtered('ring', ['new']))
    expect(lastHide()).toEqual(hideMessage(ring, ['new']))
    await select(jewel)
    expect(request).toHaveBeenCalledTimes(2)
    expect(lastHide()).toEqual(hideMessage(jewel, ['old']))
  })

  it('answers the same item again, from the cache', async () => {
    on = true
    await select(jewel)
    const before = hides().length
    pick(jewel)
    expect(hides()).toHaveLength(before + 1)
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
    expect(request).toHaveBeenCalledOnce()
  })

  it('keeps the 10 newest replies', async () => {
    on = true
    const item = (i: number): ItemRef => ({ ...noItem, type: `Base ${i}` })
    for (let i = 0; i <= 10; i++) await select(item(i))
    expect(request).toHaveBeenCalledTimes(11)
    await select(item(1))
    expect(request).toHaveBeenCalledTimes(11)
    await select(item(0))
    expect(request).toHaveBeenCalledTimes(12)
  })
})

describe('the rarity in the view', () => {
  beforeEach(() => {
    on = true
  })

  /** The view with a filtered list up for this item. */
  async function viewOf(item: ItemRef) {
    await select(item)
    open()
    listed(true)
    return view()
  }

  it('is the one that was set', async () => {
    expect(await viewOf({ ...jewel, rarity: 'rare' })).toMatchObject({ state: 'filtered', rarity: 'rare' })
  })

  it('is none for a unique searched by name, as the filter does not go by it', async () => {
    const named = { ...jewel, name: 'Watcher', rarity: 'rare' }
    expect(await viewOf(named)).toMatchObject({ state: 'filtered', rarity: null })
  })

  it('is none without a filtered list', async () => {
    request.mockResolvedValue({ status: 'no-data', label: 'Jewel' })
    expect(await viewOf({ ...jewel, rarity: 'rare' })).toMatchObject({ state: 'no-data', rarity: null })
  })

  it('renders again when only the rarity changes', async () => {
    request.mockResolvedValue(filtered('Jewel'))
    await viewOf({ ...jewel, rarity: 'rare' })
    await select({ ...jewel, rarity: 'magic' })
    // The page script drops its list for the old item first
    await select({ ...jewel, rarity: 'rare' })
    listed(true)
    const count = views.length
    pick({ ...jewel, rarity: 'magic' })
    expect(views).toHaveLength(count + 1)
  })
})

describe('replies', () => {
  it('a second flip while the request runs sends no other', async () => {
    const answer = holdRequests()
    await select(jewel)
    open()
    mods.flip()
    mods.flip()
    mods.flip()
    expect(request).toHaveBeenCalledOnce()
    await answer(0, filtered('jewel'))
    listed(true)
    expect(view()).toMatchObject({ state: 'filtered', asked: true })
  })

  it('the box closes and opens again while the request runs', async () => {
    on = true
    const answer = holdRequests()
    await select(jewel)
    open()
    mods.flip()
    close()
    open()
    expect(view()).toEqual({ open: boxes()[0], state: 'off', label: '', rarity: null, asked: false })
    await answer(0, filtered('jewel'))
    expect(request).toHaveBeenCalledOnce()
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
    listed(true)
    expect(view()).toEqual({ open: boxes()[0], state: 'filtered', label: 'jewel', rarity: null, asked: false })
  })

  it.each<[ItemModsReply, string]>([
    [{ status: 'no-item' }, ''],
    [{ status: 'no-data', label: 'Mageblood' }, 'Mageblood'],
    [{ status: 'behind' }, ''],
  ])('shows %o, hides nothing and asks once', async (reply, label) => {
    on = true
    request.mockResolvedValue(reply)
    await select(jewel)
    open()
    await tick()
    expect(view()).toMatchObject({ state: reply.status, label })
    expect(hides().every((m) => m.hide === null)).toBe(true)
    expect(request).toHaveBeenCalledOnce()
  })

  it.each<[string, () => unknown]>([
    ['unavailable', async () => ({ status: 'unavailable' })],
    ['a rejected request', () => Promise.reject(new Error('no background'))],
    [
      'a request that throws',
      () => {
        throw new Error('Extension context invalidated.')
      },
    ],
    ['no reply', async () => undefined],
    ['an unknown status', async () => ({ status: 'other', label: 'x' })],
    ['a missing label', async () => ({ status: 'no-data' })],
    ['a list that is no array', async () => ({ ...filtered('x'), hide: 'all' })],
    ['a list with other things than strings', async () => ({ ...filtered('x'), hide: ['a', 1] })],
    ['no list to keep', async () => ({ ...filtered('x'), keep: undefined })],
    ['a list to keep with other things than strings', async () => ({ ...filtered('x'), keep: [1] })],
    ['a spare that is no number', async () => ({ ...filtered('x'), spare: '5' })],
  ])('%s shows the full list and is asked again when the box opens next', async (_, reply) => {
    on = true
    request.mockImplementation(reply as () => Promise<unknown>)
    await select(jewel)
    await select(jewel)
    mods.settingsChanged()
    expect(request).toHaveBeenCalledOnce()
    open()
    await tick()
    expect(request).toHaveBeenCalledTimes(2)
    expect(view()).toEqual({ open: boxes()[0], state: 'unavailable', label: '', rarity: null, asked: false })
    expect(hides().every((m) => m.hide === null)).toBe(true)
    request.mockResolvedValue(filtered('jewel'))
    close()
    expect(request).toHaveBeenCalledTimes(2)
    open()
    await tick()
    expect(request).toHaveBeenCalledTimes(3)
    listed(true)
    expect(view()?.state).toBe('filtered')
  })
})

describe('routes', () => {
  it('a new game drops the filter and asks again once the page has answered', async () => {
    on = true
    await select(jewel)
    game = 'poe2'
    const asked = asks()
    mods.routeChanged()
    expect(lastHide()).toEqual(hideMessage(jewel, null))
    expect(asks()).toBe(asked + 1)
    expect(request).toHaveBeenCalledOnce()
    await select(jewel)
    expect(request).toHaveBeenLastCalledWith({ type: 'itemMods', game: 'poe2', item: jewel })
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
  })

  it('the same game keeps the flip and sends nothing', async () => {
    await select(jewel)
    open()
    mods.flip()
    await tick()
    listed(true)
    const before = posted.length
    mods.routeChanged()
    await tick()
    expect(posted).toHaveLength(before)
    expect(request).toHaveBeenCalledOnce()
    expect(view()).toMatchObject({ state: 'filtered', asked: true })
  })

  it('a new game ends the flip', async () => {
    await select(jewel)
    open()
    mods.flip()
    await tick()
    game = 'poe2'
    mods.routeChanged()
    expect(view()).toMatchObject({ state: 'off', asked: false })
  })

  it('leaving the trade site shows everything and stops the requests', async () => {
    on = true
    await select(jewel)
    game = null
    mods.routeChanged()
    expect(lastHide()).toEqual(hideMessage(jewel, null))
    await select(ring)
    open()
    mods.flip()
    await tick()
    expect(request).toHaveBeenCalledOnce()
    expect(view()).toMatchObject({ state: 'off', asked: false })
  })

  it('a reply that lands before the new route is reported is dropped', async () => {
    on = true
    const answer = holdRequests()
    await select(jewel)
    game = 'poe2'
    await answer(0, filtered('jewel'))
    expect(hides().every((m) => m.hide === null)).toBe(true)
  })

  it('an item that comes before the new route is reported is not looked up in the old game', async () => {
    on = true
    game = 'poe2'
    await select(jewel)
    await select(jewel)
    expect(request.mock.calls.map(([m]) => m.game)).toEqual(['poe2'])
  })
})

describe('the list on the page', () => {
  beforeEach(async () => {
    on = true
    await select(jewel)
    open()
  })

  it('the view follows what the page script says', () => {
    expect(view()?.state).toBe('off')
    listed(true)
    expect(view()?.state).toBe('filtered')
    listed(false)
    expect(view()?.state).toBe('off')
  })

  it('takes only a yes or no', () => {
    listed('true')
    listed(1)
    listed(undefined)
    expect(view()?.state).toBe('off')
    listed(true)
    listed(null)
    expect(view()?.state).toBe('filtered')
  })

  it('a closed box and a new item both end it', async () => {
    listed(true)
    close()
    open()
    expect(view()?.state).toBe('off')
    listed(true)
    request.mockResolvedValue(filtered('ring'))
    await select(ring)
    expect(view()?.state).toBe('off')
    listed(true)
    expect(view()).toMatchObject({ state: 'filtered', label: 'ring' })
  })

  it('is behind once the page script says so', () => {
    listed(false, true)
    expect(view()).toEqual({ open: boxes()[0], state: 'behind', label: '', rarity: null, asked: false })
    listed(false)
    expect(view()?.state).toBe('off')
    listed(false, 'yes')
    expect(view()?.state).toBe('off')
  })

  it('a closed box and a new item both end behind', async () => {
    listed(false, true)
    close()
    open()
    expect(view()?.state).toBe('off')
    listed(false, true)
    await select(ring)
    expect(view()?.state).toBe('off')
  })

  it('does not say behind while the filter is off', () => {
    listed(false, true)
    mods.flip()
    expect(view()).toMatchObject({ state: 'off', asked: true })
  })

  it('is unavailable once the page script has given up, until it says otherwise', () => {
    fromPage({ kind: 'stat-box-error', reason: 'no options list' })
    expect(view()).toMatchObject({ state: 'unavailable', label: '' })
    listed(true)
    expect(view()).toMatchObject({ state: 'filtered', label: 'jewel' })
    listed(false)
    expect(view()?.state).toBe('unavailable')
    mods.flip()
    expect(view()?.state).toBe('off')
  })
})

describe('a stat box that is not as expected', () => {
  const error = (reason: unknown) => fromPage({ kind: 'stat-box-error', reason })

  it('is reported when the filter is on', () => {
    on = true
    error('x'.repeat(500))
    expect(failure()).toBe('x'.repeat(200))
  })

  it('is kept until a flip while the setting is off', async () => {
    await select(jewel)
    open()
    error('no options list')
    expect(failure()).toBeUndefined()
    mods.flip()
    expect(failure()).toBe('no options list')
    expect(view()).toMatchObject({ state: 'unavailable', asked: true })
  })

  it('needs a reason', () => {
    on = true
    error({ text: 'x' })
    expect(failure()).toBeUndefined()
  })
})

describe('after a new correction', () => {
  const NEW = ['explicit.stat_1']
  beforeEach(() => {
    on = true
  })

  it('keeps the filtered list until the new one is there', async () => {
    await select(jewel)
    open()
    listed(true)
    const answer = holdRequests()
    const before = hides().length
    mods.refresh()
    expect(request).toHaveBeenCalledTimes(2)
    expect(hides()).toHaveLength(before)
    pick(jewel)
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
    await answer(0, filtered('jewel', NEW))
    expect(lastHide()).toEqual(hideMessage(jewel, NEW))
    expect(
      hides()
        .slice(before)
        .every((m) => m.hide !== null),
    ).toBe(true)
    expect(view()).toMatchObject({ state: 'filtered', label: 'jewel' })
  })

  it('forgets the kept replies of other items', async () => {
    await select(ring)
    await select(jewel)
    mods.refresh()
    await tick()
    expect(request).toHaveBeenCalledTimes(3)
    await select(ring)
    expect(request).toHaveBeenCalledTimes(4)
  })

  it('drops the answer to a request made before it', async () => {
    const answer = holdRequests()
    await select(jewel)
    mods.refresh()
    expect(request).toHaveBeenCalledTimes(2)
    await answer(0, filtered('jewel'))
    expect(hides().every((m) => m.hide === null)).toBe(true)
    await answer(1, filtered('jewel', NEW))
    expect(lastHide()).toEqual(hideMessage(jewel, NEW))
    await select(ring)
    await select(jewel)
    expect(lastHide()).toEqual(hideMessage(jewel, NEW))
  })

  it('keeps the list when the new request fails, and asks again when the box opens next', async () => {
    await select(jewel)
    open()
    listed(true)
    request.mockResolvedValueOnce(undefined)
    mods.refresh()
    await tick()
    expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
    expect(view()?.state).toBe('filtered')
    mods.settingsChanged()
    expect(request).toHaveBeenCalledTimes(2)

    close()
    const answer = holdRequests()
    const before = hides().length
    open()
    expect(request).toHaveBeenCalledTimes(3)
    expect(hides()).toHaveLength(before)
    await answer(0, filtered('jewel', NEW))
    expect(lastHide()).toEqual(hideMessage(jewel, NEW))
    close()
    open()
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('does not ask again for an item that has been asked for since the failure', async () => {
    await select(jewel)
    request.mockResolvedValueOnce(undefined)
    mods.refresh()
    await tick()
    await select(ring)
    open()
    await tick()
    expect(request).toHaveBeenCalledTimes(3)
  })

  describe('and a failed request, asks once however the filter is turned on again', () => {
    /** A list is up, and the refresh for it fails. */
    async function failWithListUp() {
      await tick()
      listed(true)
      request.mockResolvedValueOnce(undefined)
      mods.refresh()
      await tick()
      expect(request).toHaveBeenCalledTimes(2)
      expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
    }
    async function asksOnce() {
      await tick()
      expect(request).toHaveBeenCalledTimes(3)
      expect(lastHide()).toEqual(hideMessage(jewel, HIDE))
      mods.settingsChanged()
      expect(request).toHaveBeenCalledTimes(3)
    }
    const setting = (next: boolean) => {
      on = next
      mods.settingsChanged()
    }

    describe('with the setting off', () => {
      beforeEach(async () => {
        on = false
        await select(jewel)
        open()
        mods.flip()
        await failWithListUp()
      })

      it('by a flip in the next box', async () => {
        close()
        open()
        expect(request).toHaveBeenCalledTimes(2)
        mods.flip()
        await asksOnce()
      })

      it('by a flip off and on in the same box', async () => {
        mods.flip()
        expect(request).toHaveBeenCalledTimes(2)
        mods.flip()
        await asksOnce()
      })

      it('by the setting, changed while the next box is open', async () => {
        close()
        open()
        setting(true)
        await asksOnce()
      })
    })

    describe('with the setting on', () => {
      beforeEach(async () => {
        await select(jewel)
        open()
        await failWithListUp()
      })

      it('by a flip off and on in the same box', async () => {
        mods.flip()
        mods.flip()
        await asksOnce()
      })

      it('by the setting, turned off and on while the box is open', async () => {
        setting(false)
        expect(request).toHaveBeenCalledTimes(2)
        setting(true)
        await asksOnce()
      })

      it('after a flip off, when the box closes', async () => {
        mods.flip()
        close()
        await asksOnce()
      })
    })

    it('when the request fails after the filter was turned off', async () => {
      on = false
      await select(jewel)
      open()
      mods.flip()
      await tick()
      const answer = holdRequests()
      mods.refresh()
      mods.flip()
      await answer(0, undefined)
      request.mockImplementation(async () => filtered('jewel'))
      mods.flip()
      await asksOnce()
    })
  })

  it('asks nothing while the filter is off, and asks again once it is on', async () => {
    await select(jewel)
    on = false
    mods.settingsChanged()
    const before = posted.length
    mods.refresh()
    expect(posted).toHaveLength(before)
    expect(request).toHaveBeenCalledOnce()
    on = true
    mods.settingsChanged()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does nothing once stopped', async () => {
    await select(jewel)
    mods.stop()
    mods.refresh()
    expect(request).toHaveBeenCalledOnce()
  })
})

it('used is false until a flip, and stays true after it', async () => {
  await select(jewel)
  open()
  mods.showAll()
  expect(mods.used()).toBe(false)
  mods.flip()
  expect(mods.used()).toBe(true)
  mods.flip()
  close()
  game = 'poe2'
  mods.routeChanged()
  expect(mods.used()).toBe(true)
})

it('stop shows everything again and ends it all', async () => {
  on = true
  const answer = holdRequests()
  await select(jewel)
  await answer(0, filtered('jewel'))
  await select(ring)
  const rendered = views.length
  mods.stop()
  expect(lastHide()).toEqual(hideMessage(ring, null))
  const before = posted.length
  await answer(1, filtered('ring'))
  await select(jewel)
  open()
  expect(posted).toHaveLength(before)
  expect(views).toHaveLength(rendered)
})
