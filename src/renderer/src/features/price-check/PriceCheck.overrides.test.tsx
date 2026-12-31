// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import {
  entryAtScope,
  type ItemOverrides,
  type OverrideScope,
  type PriceCheckOverride,
  sameOverride,
} from '@shared/price-check-overrides'
import type { PoeItem } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PriceCheck } from './PriceCheck'
import type { StatFilter } from './types'

vi.mock('../../shared/use-auth', () => ({
  useAuth: () => ({ auth: { loggedIn: true }, loggedIn: true, login: vi.fn() }),
}))

const item = (over: Partial<PoeItem> = {}): PoeItem =>
  ({
    itemClass: 'Rings',
    rarity: 'Rare',
    name: 'Doom Loop',
    baseType: 'Ruby Ring',
    itemLevel: 84,
    quality: 0,
    sockets: '',
    corrupted: false,
    identified: true,
    stackSize: 1,
    influence: [],
    explicits: [],
    implicits: [],
    enchants: [],
    imbues: [],
    ...over,
  }) as unknown as PoeItem

const LIFE = '+80 to maximum Life'
const FIRE = '+40% to Fire Resistance'

const stat = (id: string, text: string, extra: Partial<StatFilter> = {}): StatFilter => ({
  id,
  text,
  value: 40,
  min: 40,
  max: null,
  enabled: false,
  type: 'explicit',
  ...extra,
})

const FILTERS: StatFilter[] = [stat('explicit.life', LIFE), stat('explicit.fire', FIRE)]

const RARE: OverrideScope[] = [
  { kind: 'base', value: 'Ruby Ring' },
  { kind: 'class', value: 'Rings' },
  { kind: 'all', value: '' },
]

const UNIQUE: OverrideScope[] = [
  { kind: 'unique', value: 'Headhunter' },
  { kind: 'all', value: '' },
]

/** Stands in for the main process: one saved list that outlives a mounted panel. */
function stubApi(scopes: OverrideScope[] = RARE, saved: PriceCheckOverride[] = []) {
  let entries = saved
  const answer = (): ItemOverrides => ({ scopes, entries: [...entries] })
  const at = (kind: string) => scopes.find((s) => s.kind === kind)!
  const api = {
    onRateLimit: () => () => {},
    onTradePenalty: () => () => {},
    checkBulkItem: async () => false,
    exchangeDetails: async () => null,
    uniqueTracker: async () => null,
    getSettings: async () => ({ activeProfile: { league: 'Standard' }, tradeNeverAutoSearch: true }),
    tradeSearch: vi.fn(async () => ({ total: 0, listings: [], queryId: 'q', remainingIds: [] })),
    recordPrefObservation: vi.fn(),
    forgetLearnedPreference: vi.fn(),
    getPriceCheckOverrides: vi.fn(async () => answer()),
    setPriceCheckOverride: vi.fn(
      async (_session: number, kind: string, target: { id: string }, enabled: boolean, text: string) => {
        const scope = at(kind)
        const next = { ...target, scope: scope.kind, value: scope.value, enabled, text }
        entries = [...entries.filter((e) => !sameOverride(e, next)), next]
        return answer()
      },
    ),
    clearPriceCheckOverride: vi.fn(async (_session: number, kind: string, target: { id: string }) => {
      const hit = entryAtScope(entries, at(kind), target)
      entries = entries.filter((e) => e !== hit)
      return answer()
    }),
  }
  vi.stubGlobal('api', api)
  return api
}

async function open(filters = FILTERS, over: Partial<PoeItem> = {}, learned: Record<string, boolean> = {}) {
  const view = render(
    <PriceCheck
      item={item(over)}
      statFilters={filters}
      league="Standard"
      poeVersion={1}
      sessionId={1}
      learnedDecisions={learned}
      onClose={() => {}}
    />,
  )
  await act(async () => {})
  return view
}

const box = (name: string) => screen.getByRole('checkbox', { name })
const rightClick = (text: string) => fireEvent.contextMenu(screen.getByText(text))
const menu = () => document.querySelector<HTMLElement>('[data-context-menu]')
const choose = async (label: string) => {
  fireEvent.click(screen.getByRole('button', { name: label }))
  await act(async () => {})
}
const flip = async (label: string) => {
  fireEvent.click(screen.getByRole('switch', { name: label }))
  await act(async () => {})
}
const pin = (scope: string) => screen.queryByTitle(`Your override: ${scope}`)
const memory = () => localStorage.getItem('scalpel-pc-memory-poe1') ?? '[]'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('PriceCheck override menu', () => {
  it('names the scopes of a rare item', async () => {
    stubApi()
    await open()
    rightClick(LIFE)
    const lines = within(menu()!).getAllByText(/^(Tick|For)/)
    expect(lines.map((l) => l.textContent)).toEqual([
      'Tick by default',
      'For all Rings',
      'For Ruby Ring',
      'For all items',
    ])
  })

  it('names the scopes of a unique', async () => {
    stubApi(UNIQUE)
    await open(FILTERS, { rarity: 'Unique', name: 'Headhunter' })
    rightClick(LIFE)
    const lines = within(menu()!).getAllByText(/^For/)
    expect(lines.map((l) => l.textContent)).toEqual(['For Headhunter', 'For all items'])
  })

  it('does not open before the defaults have settled', async () => {
    const api = stubApi()
    api.getPriceCheckOverrides.mockImplementation(() => new Promise(() => {}))
    await open()
    rightClick(LIFE)
    expect(menu()).toBeNull()
  })

  it('ticks the row when switched on, without showing Reset, remembering the item or searching', async () => {
    const api = stubApi()
    await open()
    rightClick(LIFE)
    await flip('For all Rings')
    expect(box(LIFE)).toBeChecked()
    expect(box(FIRE)).not.toBeChecked()
    expect(pin('all Rings')).not.toBeNull()
    expect(screen.getByRole('switch', { name: 'For all Rings' })).toBeChecked()
    expect(screen.queryByText('Reset')).toBeNull()
    expect(memory()).toBe('[]')
    expect(api.tradeSearch).not.toHaveBeenCalled()
    expect(api.setPriceCheckOverride).toHaveBeenCalledWith(1, 'class', { id: 'explicit.life' }, true, LIFE)
  })

  it('goes back to the default and leaves the row as it is', async () => {
    const api = stubApi()
    await open()
    rightClick(LIFE)
    await flip('For all Rings')
    await choose('For all Rings: Back to default')
    expect(api.clearPriceCheckOverride).toHaveBeenCalledWith(1, 'class', { id: 'explicit.life' })
    expect(pin('all Rings')).toBeNull()
    expect(box(LIFE)).toBeChecked()
    expect(screen.queryByText('Reset')).toBeNull()
  })

  it('keeps the override when the panel is rebuilt', async () => {
    stubApi()
    const first = await open()
    rightClick(LIFE)
    await flip('For all items')
    first.unmount()
    await open()
    expect(box(LIFE)).toBeChecked()
    expect(pin('all items')).not.toBeNull()
    expect(screen.queryByText('Reset')).toBeNull()
  })

  it('opens and searches when overrides cannot be read', async () => {
    const api = stubApi()
    api.getPriceCheckOverrides.mockRejectedValue(new Error('no'))
    await open()
    rightClick(LIFE)
    expect(menu()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Search Trade' }))
    await act(async () => {})
    expect(api.tradeSearch).toHaveBeenCalledOnce()
  })

  it('leaves everything as it was when saving fails', async () => {
    const api = stubApi()
    api.setPriceCheckOverride.mockRejectedValue(new Error('no'))
    await open()
    rightClick(LIFE)
    await flip('For all Rings')
    expect(box(LIFE)).not.toBeChecked()
    expect(pin('all Rings')).toBeNull()
  })

  it('keeps a row an override turned on above the fold after it is unticked', async () => {
    stubApi(UNIQUE, [{ scope: 'all', value: '', id: 'explicit.life', enabled: true }])
    await open(FILTERS, { rarity: 'Unique', name: 'Headhunter' })
    fireEvent.click(box(LIFE))
    fireEvent.click(screen.getByRole('button', { name: 'Search Trade' }))
    await act(async () => {})
    expect(box(LIFE)).not.toBeChecked()
  })

  it('forgets a learned preference and keeps the tick', async () => {
    const api = stubApi()
    await open(FILTERS, {}, { 'explicit.life': true })
    expect(screen.getByTitle('Learned Preference')).not.toBeNull()
    rightClick(LIFE)
    fireEvent.click(screen.getByRole('button', { name: 'Forget learned preference' }))
    expect(api.forgetLearnedPreference).toHaveBeenCalledWith(1, 'explicit.life')
    expect(screen.queryByTitle('Learned Preference')).toBeNull()
    expect(box(LIFE)).toBeChecked()
    expect(menu()).toBeNull()
  })

  it('shows the pin in place of the lightbulb', async () => {
    stubApi(RARE, [{ scope: 'all', value: '', id: 'explicit.life', enabled: true }])
    await open(FILTERS, {}, { 'explicit.life': true })
    expect(pin('all items')).not.toBeNull()
    expect(screen.queryByTitle('Learned Preference')).toBeNull()
  })

  it('sets a chip to Any when switched off', async () => {
    const corrupted = stat('misc.corrupted', 'Corrupted', { type: 'misc', chipState: 'no', value: null, min: null })
    stubApi()
    await open([corrupted, ...FILTERS])
    const chip = () => screen.getByRole('button', { name: /^Corrupted/ })
    expect(chip()).toHaveTextContent('No')
    fireEvent.contextMenu(chip())
    await flip('For all items')
    expect(chip().textContent).toBe('Corrupted')
    expect(chip()).toHaveAttribute('title', 'Your override: all items')
    expect(chip().querySelector('svg')).not.toBeNull()
    expect(screen.queryByText('Reset')).toBeNull()
  })

  it('records nothing for a row that had an override, even one cleared again', async () => {
    const api = stubApi()
    const view = await open()
    rightClick(LIFE)
    await flip('For all Rings')
    await choose('For all Rings: Back to default')
    view.unmount()
    expect(api.recordPrefObservation).toHaveBeenCalledWith(1, [
      { id: 'explicit.fire', type: 'explicit', enabled: false, base: false },
    ])
  })

  it('records nothing for a row that opened with an override', async () => {
    const api = stubApi(RARE, [{ scope: 'all', value: '', id: 'explicit.life', enabled: true }])
    const view = await open()
    view.unmount()
    expect(api.recordPrefObservation).toHaveBeenCalledWith(1, [
      { id: 'explicit.fire', type: 'explicit', enabled: false, base: false },
    ])
  })

  it('still records nothing for that row after the panel is rebuilt', async () => {
    const api = stubApi()
    const filters = [...FILTERS]
    const view = await open(filters)
    rightClick(LIFE)
    await flip('For all Rings')
    await choose('For all Rings: Back to default')
    view.unmount()
    const again = await open(filters)
    api.recordPrefObservation.mockClear()
    again.unmount()
    expect(api.recordPrefObservation).toHaveBeenCalledWith(1, [
      { id: 'explicit.fire', type: 'explicit', enabled: false, base: false },
    ])
  })

  it('keeps a chip in view while its menu is open, though it is off and the rest are folded', async () => {
    const chips = ['misc.corrupted', 'misc.mirrored', 'misc.veiled'].map((id) =>
      stat(id, id, { type: 'misc', chipState: 'no', value: null, min: null }),
    )
    stubApi()
    await open([...chips, ...FILTERS])
    const chip = screen.getByRole('button', { name: /^misc.corrupted/ })
    fireEvent.mouseEnter(chip.parentElement!)
    fireEvent.contextMenu(chip)
    fireEvent.mouseLeave(chip.parentElement!)
    await flip('For all items')
    expect(pin('all items')).toBeInTheDocument()
  })

  it('stops and restarts prioritizing fractured mods without searching or showing Reset', async () => {
    const api = stubApi()
    const view = await open([
      stat('fractured.life', `${LIFE} (Fractured)`, { type: 'fractured', enabled: true }),
      stat('explicit.life', LIFE, { unfracturedDefault: true }),
      FILTERS[1],
    ])
    rightClick(`${LIFE} (Fractured)`)
    await choose("Don't prioritize fractured mods")
    expect(api.setPriceCheckOverride).toHaveBeenCalledWith(1, 'all', { id: 'choice.fractured_mods' }, false, '')
    expect(box(`${LIFE} (Fractured)`)).not.toBeChecked()
    expect(box(LIFE)).toBeChecked()
    expect(screen.queryByText('Reset')).toBeNull()

    rightClick(LIFE)
    await choose('Prioritize fractured mods')
    expect(box(`${LIFE} (Fractured)`)).toBeChecked()
    expect(box(LIFE)).not.toBeChecked()
    expect(api.tradeSearch).not.toHaveBeenCalled()

    view.unmount()
    expect(api.recordPrefObservation).toHaveBeenCalledWith(1, [
      { id: 'explicit.fire', type: 'explicit', enabled: false, base: false },
    ])
  })

  it('saves a default for the Base chip and shows the pin on it', async () => {
    const base = stat('misc.basetype', 'Ruby Ring', { type: 'misc', value: null, min: null })
    const ilvl = stat('misc.ilvl', 'iLvl: 84', { type: 'misc', value: 84, min: null })
    stubApi()
    await open([base, ilvl, { ...FILTERS[0], enabled: true }])
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Base' }))
    await flip('For all Rings')
    expect(box(LIFE)).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Base' })).toHaveAttribute('title', 'Your override: all Rings')
    expect(screen.queryByText('Reset')).toBeNull()
  })

  it('does not narrow a warrant to a support set Off while the search was running', async () => {
    const api = stubApi()
    const skill = { mercenarySkills: [{ name: 'Bladefall', supports: [] }] }
    let answer: (v: unknown) => void = () => {}
    api.tradeSearch.mockImplementation(() => new Promise((r) => (answer = r as typeof answer)) as never)
    const row = { value: null, min: null, type: 'mercenary' }
    await open([
      stat('mercenary.skill_1', 'Bladefall', { ...row, enabled: true }),
      stat('mercenary.support_1', 'Unleash', { ...row, mercenarySkillId: 'mercenary.skill_1' }),
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Search Trade' }))
    fireEvent.click(screen.getByText(/more filter/))
    rightClick('Unleash')
    await flip('For all items')
    await flip('For all items')
    const listings = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, account: 'a', price: null, itemData: skill }))
    await act(async () => answer({ total: 5000, listings, queryId: 'q', remainingIds: [] }))
    expect(box('Unleash')).not.toBeChecked()
    expect(api.tradeSearch).toHaveBeenCalledTimes(1)
  })
})
