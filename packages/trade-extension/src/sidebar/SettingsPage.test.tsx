// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseBackup } from '../bookmarks/bt-format'
import type { Rates } from '../background/prices'
import { syncEnhancerSettings } from '../content/settings-sync'
import { createRowObserver } from '../content/row-observer'
import { listing, makeCtx, poe1Sel, stubRaf, tick, buildResults } from '../content/test-helpers'
import { createEquivalentPricing } from '../enhancers/equivalent-pricing'
import { ListingStore } from '../listings/store'
import { KEYS } from '../storage/schema'
import { createMemoryStorage } from '../storage/memory-kv'
import { Sidebar } from './Sidebar'
import { makeStoryEnv } from './story-env'

const rates: Rates = {
  game: 'poe1',
  league: 'Standard',
  chaosPerDivine: 200,
  chaosValue: { chaos: 1, divine: 200 },
  fetchedAt: 0,
}

let raf: ReturnType<typeof stubRaf>
beforeEach(() => {
  raf = stubRaf()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const persisted = (mem: ReturnType<typeof createMemoryStorage>) =>
  (mem.data.get(KEYS.settings) as { data: { enhancers: Record<string, boolean> } } | undefined)?.data

/** Result rows with a price, decorated by the real equivalentPricing enhancer, following the env's settings. */
async function liveRows(env: ReturnType<typeof makeStoryEnv>) {
  const { root, set } = buildResults(['a', 'b'])
  document.body.appendChild(root)
  for (const r of set.children) {
    const price = document.createElement('div')
    price.className = 'details'
    price.innerHTML = '<span class="price">x</span>'
    r.appendChild(price)
  }
  const store = new ListingStore()
  store.put(['a', 'b'].map((id) => ({ ...listing(id), price: { amount: 500, currency: 'chaos' } })))
  const e = createEquivalentPricing({ getRates: async () => rates })
  const ctx = () => ({ ...makeCtx()(), settings: env.settings.getState().settings })
  await e.prepare?.(ctx())
  const ro = createRowObserver(root, poe1Sel, store, [e], ctx)
  // The content app's wiring: a feature turned on re-prepares (it skipped prepare while off).
  const off = syncEnhancerSettings(env.settings, (on) => (on.length ? void ro.rePrepare(on) : ro.refresh()))
  await tick()
  raf.flushRaf()
  return { set, stop: () => (off(), ro.stop(), root.remove()) }
}

const sectionBtn = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}(?:\\s+\\d+)?$`) })
const expand = (name: string) => fireEvent.click(sectionBtn(name))
const expandAll = () => fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))

describe('SettingsPage sections and search', () => {
  it('renders all 5 categories collapsed by default and toggles them individually', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'settings' })} />)
    expect(screen.queryAllByRole('switch')).toHaveLength(0)

    const sections = ['Trade listings', 'Search', 'Trade site', 'Appearance', 'Backup']
    for (const name of sections) {
      expect(sectionBtn(name).getAttribute('aria-expanded')).toBe('false')
    }

    const searchBtn = sectionBtn('Search')
    fireEvent.click(searchBtn)
    expect(searchBtn.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('switch')).toHaveLength(7)

    fireEvent.click(searchBtn)
    expect(searchBtn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryAllByRole('switch')).toHaveLength(0)
  })

  it('expands and collapses all categories with the toolbar buttons', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'settings' })} />)
    const expandBtn = screen.getByRole('button', { name: 'Expand all' }) as HTMLButtonElement
    const collapseBtn = screen.getByRole('button', { name: 'Collapse all' }) as HTMLButtonElement
    expect(expandBtn.disabled).toBe(false)
    expect(collapseBtn.disabled).toBe(true)

    fireEvent.click(expandBtn)
    expect(screen.getAllByRole('switch')).toHaveLength(19)
    expect(expandBtn.disabled).toBe(true)
    expect(collapseBtn.disabled).toBe(false)

    fireEvent.click(collapseBtn)
    expect(screen.queryAllByRole('switch')).toHaveLength(0)
    expect(expandBtn.disabled).toBe(false)
    expect(collapseBtn.disabled).toBe(true)
  })

  it('keeps sections open when you switch pages and come back', () => {
    const env = makeStoryEnv({ page: 'settings' })
    render(<Sidebar env={env} />)
    expand('Search')
    act(() => env.layout.getState().set({ page: 'bookmarks' }))
    expect(screen.queryAllByRole('switch')).toHaveLength(0)
    act(() => env.layout.getState().set({ page: 'settings' }))
    expect(sectionBtn('Search').getAttribute('aria-expanded')).toBe('true')
    expect(sectionBtn('Appearance').getAttribute('aria-expanded')).toBe('false')
  })

  it('ignores saved sections it does not know', () => {
    const env = makeStoryEnv({ page: 'settings' })
    env.layout.getState().set({ openSections: ['gone', 'appearance'] })
    render(<Sidebar env={env} />)
    expect(sectionBtn('Appearance').getAttribute('aria-expanded')).toBe('true')
    expandAll()
    expect((screen.getByRole('button', { name: 'Expand all' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('filters by label, description, and section title, auto-expands matches, and restores state on clear', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'settings' })} />)
    const input = screen.getByRole('textbox', { name: 'Search settings...' })

    // Label match; toolbar buttons disabled and header click does not mutate saved open state
    fireEvent.change(input, { target: { value: 'fuzzy' } })
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(screen.getByRole('switch', { name: 'Always fuzzy stat search' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Appearance' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Expand all' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Collapse all' }) as HTMLButtonElement).disabled).toBe(true)
    const matchedSearchBtn = sectionBtn('Search') as HTMLButtonElement
    expect(matchedSearchBtn.disabled).toBe(true)
    fireEvent.click(matchedSearchBtn)

    // Description match
    fireEvent.change(input, { target: { value: 'poe.ninja' } })
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(screen.getByRole('switch', { name: 'Price conversion' })).toBeTruthy()

    // Section title match shows all items in that section
    fireEvent.change(input, { target: { value: 'trade site' } })
    expect(screen.getAllByRole('switch')).toHaveLength(2)

    // Non-toggle sections match by their content
    fireEvent.change(input, { target: { value: 'Charcoal' } })
    expect(screen.getByRole('button', { name: 'Charcoal' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Backup' })).toBeNull()

    fireEvent.change(input, { target: { value: 'Text size' } })
    expect(screen.getByRole('button', { name: '125%' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Custom' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Backup' })).toBeNull()

    fireEvent.change(input, { target: { value: 'Left' } })
    expect(screen.getByRole('radio', { name: 'Left' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Backup' })).toBeNull()

    fireEvent.change(input, { target: { value: 'Import' } })
    expect(screen.getByRole('button', { name: 'Import backup...' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Appearance' })).toBeNull()

    // No matches
    fireEvent.change(input, { target: { value: 'zzzz-no-match' } })
    expect(screen.getByText('No matching settings.')).toBeTruthy()
    expect(screen.queryAllByRole('switch')).toHaveLength(0)

    // Clearing restores collapsed state (even after clicking matched header while searching)
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.queryAllByRole('switch')).toHaveLength(0)
    expect(sectionBtn('Search').getAttribute('aria-expanded')).toBe('false')
    expect((sectionBtn('Search') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('SettingsPage enhancer toggles', () => {
  it('toggling equivalentPricing off removes its decorations from rendered rows and persists', async () => {
    const mem = createMemoryStorage()
    const env = makeStoryEnv({ page: 'settings', storage: mem })
    const rows = await liveRows(env)
    render(<Sidebar env={env} />)
    expand('Trade listings')
    expect(rows.set.querySelectorAll('[data-st-equivalent]')).toHaveLength(2)

    const toggle = screen.getByRole('switch', { name: 'Price conversion' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    act(() => {
      fireEvent.click(toggle)
    })
    raf.flushRaf()

    expect(rows.set.querySelectorAll('[data-st-equivalent]')).toHaveLength(0)
    expect(env.settings.getState().settings.enhancers.equivalentPricing).toBe(false)
    await tick()
    expect(persisted(mem)?.enhancers.equivalentPricing).toBe(false)
    rows.stop()
  })

  it('turning it back on re-applies the decorations without a reload', async () => {
    const env = makeStoryEnv({ page: 'settings' })
    env.settings.getState().update({ enhancers: { equivalentPricing: false } })
    const rows = await liveRows(env)
    render(<Sidebar env={env} />)
    expand('Trade listings')
    expect(rows.set.querySelectorAll('[data-st-equivalent]')).toHaveLength(0)

    act(() => {
      fireEvent.click(screen.getByRole('switch', { name: 'Price conversion' }))
    })
    await tick()
    await tick()
    raf.flushRaf()
    expect(rows.set.querySelectorAll('[data-st-equivalent]')).toHaveLength(2)
    rows.stop()
  })

  it('gives every toggle a description', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'settings' })} />)
    expandAll()
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(19)
    for (const s of switches) expect(s.getAttribute('aria-describedby')).toBeTruthy()
  })
})

describe('SettingsPage options', () => {
  it.each([
    ['Always fuzzy stat search', 'fuzzyStats'],
    ['Scroll to change numbers', 'wheelNumbers'],
    ['Drag to change numbers', 'scrubNumbers'],
    ['Compact header', 'compactHeader'],
  ])('%s starts off, and saves when turned on', async (name, key) => {
    const mem = createMemoryStorage()
    render(<Sidebar env={makeStoryEnv({ page: 'settings', storage: mem })} />)
    expandAll()
    const toggle = screen.getByRole('switch', { name })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    await tick()
    expect(persisted(mem)).toMatchObject({ [key]: true })
  })

  it.each([
    ['Only mods the item can have', 'itemMods'],
    ['Search by tiers (when applicable)', 'tierEntry'],
    ['Roll sliders for uniques', 'rollSliders'],
    ['Prefix and suffix labels', 'affixChips'],
  ])('%s starts on, and saves when turned off', async (name, key) => {
    const mem = createMemoryStorage()
    render(<Sidebar env={makeStoryEnv({ page: 'settings', storage: mem })} />)
    expand('Search')
    const toggle = screen.getByRole('switch', { name })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(toggle)
    await tick()
    expect(persisted(mem)).toMatchObject({ [key]: false })
  })
})

describe('SettingsPage theme', () => {
  it('saves the picked theme', async () => {
    const mem = createMemoryStorage()
    const env = makeStoryEnv({ page: 'settings', storage: mem })
    render(<Sidebar env={env} />)
    expand('Appearance')
    expect(env.settings.getState().settings.theme).toBe('charcoal')
    const names = ['Charcoal', 'Game', 'Navy/Gold', 'Black/White']
    for (const name of names) expect(screen.getByRole('button', { name })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Game' }))
    await tick()
    expect(persisted(mem)).toMatchObject({ theme: 'game' })
  })
})

describe('SettingsPage text size', () => {
  it('defaults to 100%, supports % presets and custom ScrubInput scale, persists, and returns to preset mode', async () => {
    const mem = createMemoryStorage()
    const env = makeStoryEnv({ page: 'settings', storage: mem })
    const { container } = render(<Sidebar env={env} />)
    expand('Appearance')
    const defaultBtn = screen.getByRole('button', { name: '100%' })
    const preset125 = screen.getByRole('button', { name: '125%' })
    const customBtn = screen.getByRole('button', { name: 'Custom' })
    expect(defaultBtn.getAttribute('aria-pressed')).toBe('true')
    expect(customBtn.getAttribute('aria-pressed')).toBe('false')
    const sidebar = container.querySelector('.st-sidebar') as HTMLElement
    expect(sidebar.style.getPropertyValue('--font-scale')).toBe('1')

    fireEvent.click(preset125)
    expect(preset125.getAttribute('aria-pressed')).toBe('true')
    expect(sidebar.style.getPropertyValue('--font-scale')).toBe('1.25')
    await tick()
    expect(persisted(mem)).toMatchObject({ fontScale: 1.25 })

    fireEvent.click(customBtn)
    expect(customBtn.getAttribute('aria-pressed')).toBe('true')
    expect(preset125.getAttribute('aria-pressed')).toBe('false')
    const scrub = screen.getByRole('button', { name: 'Text size 125%' })
    fireEvent.click(scrub)
    const spin = screen.getByRole('spinbutton', { name: 'Text size' })
    fireEvent.change(spin, { target: { value: '135' } })
    fireEvent.keyDown(spin, { key: 'Enter' })

    expect(sidebar.style.getPropertyValue('--font-scale')).toBe('1.35')
    await tick()
    expect(persisted(mem)).toMatchObject({ fontScale: 1.35 })

    fireEvent.click(defaultBtn)
    expect(defaultBtn.getAttribute('aria-pressed')).toBe('true')
    expect(customBtn.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('button', { name: /^Text size \d+%$/ })).toBeNull()
    expect(sidebar.style.getPropertyValue('--font-scale')).toBe('1')
    await tick()
    expect(persisted(mem)).toMatchObject({ fontScale: 1 })
  })

  it('keeps Custom and ScrubInput mounted when editing a saved custom value to a preset value', async () => {
    const mem = createMemoryStorage()
    const env = makeStoryEnv({ page: 'settings', storage: mem })
    env.settings.getState().update({ fontScale: 1.35 })
    render(<Sidebar env={env} />)
    expand('Appearance')

    const customBtn = screen.getByRole('button', { name: 'Custom' })
    expect(customBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Text size 135%' }))
    const spin = screen.getByRole('spinbutton', { name: 'Text size' })
    fireEvent.change(spin, { target: { value: '125' } })
    fireEvent.keyDown(spin, { key: 'Enter' })

    expect(customBtn.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Text size 125%' })).toBeTruthy()
    await tick()
    expect(persisted(mem)).toMatchObject({ fontScale: 1.25 })
  })
})

describe('SettingsPage layout', () => {
  it('switches the dock side through the layout store, which persists it', async () => {
    const mem = createMemoryStorage()
    const env = makeStoryEnv({ page: 'settings', storage: mem })
    render(<Sidebar env={env} />)
    expand('Appearance')
    act(() => {
      fireEvent.click(screen.getByRole('radio', { name: 'Left' }))
    })
    expect(env.layout.getState().side).toBe('left')
    await tick()
    expect(env.settings.getState().settings.sidebarSide).toBe('left')
  })
})

const backup = readFileSync(
  join(process.cwd(), 'packages/trade-extension/test/fixtures/backups/bt-full-backup.txt'),
  'utf8',
)

const importBackup = (text: string) => {
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: text } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }))
}

describe('SettingsPage backup', () => {
  it('opens the shared import dialog; a real import saves folders', () => {
    const env = makeStoryEnv({ page: 'settings' })
    render(<Sidebar env={env} />)
    expand('Backup')
    fireEvent.click(screen.getByRole('button', { name: 'Import backup...' }))
    importBackup(backup)
    expect(env.bookmarks.getState().data.folders.length).toBeGreaterThan(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('Folders imported: ')
  })

  it('an unreadable paste imports nothing', () => {
    const env = makeStoryEnv({ page: 'settings' })
    render(<Sidebar env={env} />)
    expand('Backup')
    fireEvent.click(screen.getByRole('button', { name: 'Import backup...' }))
    importBackup('not a backup')
    expect(env.bookmarks.getState().data.folders).toHaveLength(0)
  })

  it('exports every folder as the full backup text', () => {
    const env = makeStoryEnv({ page: 'settings' })
    render(<Sidebar env={env} />)
    expand('Backup')
    fireEvent.click(screen.getByRole('button', { name: 'Import backup...' }))
    importBackup(backup)
    fireEvent.click(screen.getByRole('button', { name: 'Export backup...' }))
    const text = (within(screen.getByRole('dialog')).getByRole('textbox') as HTMLTextAreaElement).value
    expect(parseBackup(text).folders).toHaveLength(parseBackup(backup).folders.length)
  })

  it('disables Export when there is nothing to export', () => {
    render(<Sidebar env={makeStoryEnv({ page: 'settings' })} />)
    expand('Backup')
    expect((screen.getByRole('button', { name: 'Export backup...' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
