// @vitest-environment jsdom
import { createRef } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WAYSTONE_MODS } from '@shared/data/regex/waystone-mods'
import { DANGER_COLORS } from '@shared/data/regex/map-mods'
import { PoeVersionProvider } from '../../shared/poe-version-context'
import type { GeneratorHandle, GeneratorProps } from './generator-types'
import { WaystonesGenerator } from './WaystonesGenerator'
import { formatModText } from './mapmods-helpers'

// Exercise a patch with one new type and one token still awaiting ExileData.
vi.mock(import('@shared/data/regex/vendor/waystones/Waystone.Gen'), async (original) => {
  const { waystoneRegex } = await original()
  const prefix = { prefix: true, ranges: [], values: [], tags: [] }
  return {
    waystoneRegex: [
      ...waystoneRegex,
      { ...prefix, id: 101, name: 'New affix', regex: 'new affix' },
      { ...prefix, id: 102, name: 'Pending affix', regex: 'pending affix' },
    ],
  }
})

vi.mock(import('@shared/data/regex/waystone-rewards.json'), async (original) => {
  const { default: data } = await original()
  return { default: { ...data, byId: { ...data.byId, 101: { type: 'FutureType', rewards: { dropChance: 5 } } } } }
})

function openWaystones(regexLang: GeneratorProps['regexLang'] = 'en') {
  const ref = createRef<GeneratorHandle>()
  const onRegexChange = vi.fn<GeneratorProps['onRegexChange']>()
  const onAutoTagsChange = vi.fn<GeneratorProps['onAutoTagsChange']>()
  const { unmount } = render(
    <PoeVersionProvider version={2}>
      <WaystonesGenerator
        ref={ref}
        regexLang={regexLang}
        onRegexChange={onRegexChange}
        onAutoTagsChange={onAutoTagsChange}
        sharedSaveChip={null}
        sharedLoadChip={null}
        sharedNewChip={null}
        sharedSavePanel={null}
        sharedSavedPresets={null}
      />
    </PoeVersionProvider>,
  )
  return {
    ref,
    unmount,
    regex: () => onRegexChange.mock.lastCall![0],
    tags: () => onAutoTagsChange.mock.lastCall![0],
  }
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const bonuses = () => screen.getAllByTitle('Base waystone bonuses')

describe('Waystone modifier lists', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('api', { onRateLimit: () => () => {} })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps selection separate from the roll editor and restores focus after a keyboard edit', () => {
    openWaystones()
    click('Avoid')
    expect(screen.getByRole('button', { name: 'Avoid', pressed: true })).toBeVisible()
    const name = /increased Monster Damage/
    const checkbox = screen.getByRole('checkbox', { name, checked: false })
    fireEvent.click(checkbox)
    const editor = screen.getByRole('button', { name: /increased Monster Damage.*5-24/ })
    fireEvent.keyDown(editor, { key: 'Enter' })
    const field = screen.getByRole('spinbutton', { name })
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: '17' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(editor).toHaveFocus()
    expect(editor).toHaveTextContent('17')
    expect(checkbox).toBeChecked()
  })

  it('labels the qualifiers, accepts zero revives, clamps tiers and cancels edits with Escape', () => {
    openWaystones()
    const normal = screen.getByRole('checkbox', { name: 'Normal' })
    fireEvent.click(normal)
    expect(normal).toBeChecked()
    const edit = (name: string, value: string, key = 'Enter') => {
      const editor = screen.getByRole('button', { name: new RegExp(name) })
      fireEvent.keyDown(editor, { key: ' ' })
      const field = screen.getByRole('spinbutton', { name })
      fireEvent.change(field, { target: { value } })
      fireEvent.keyDown(field, { key })
      expect(editor).toHaveFocus()
      return editor
    }
    expect(edit('Max revives', '0')).toHaveTextContent('0')
    expect(edit('Max revives', '4', 'Escape')).toHaveTextContent('0')
    expect(edit('Max revives', '')).toHaveTextContent('6')
    expect(edit('Min tier', '21')).toHaveTextContent('16')
  })

  it('matches saved filters by their active rolls, mode and qualifiers regardless of tag text or selection order', () => {
    const { ref } = openWaystones()
    const saved = {
      id: 'test',
      generator: 'waystones',
      nightmare: false,
      want: [-1591080103, -2081659203],
      avoid: [457744569],
      wantMode: 'all' as const,
      wantValues: { [-1591080103]: 18 },
      avoidValues: { 457744569: 12 },
      qualifiers: { tierMin: 12, packSize: 30 },
    }
    act(() => ref.current!.applyPreset(saved))
    const matches = ref.current!.matchesPreset
    expect(matches({ ...saved, want: [...saved.want].reverse() })).toBe(true)
    expect(matches({ ...saved, wantValues: { ...saved.wantValues, 101: 7 } })).toBe(true)
    expect(matches({ ...saved, wantValues: { [-1591080103]: 17 } })).toBe(false)
    expect(matches({ ...saved, avoidValues: {} })).toBe(false)
    expect(matches({ ...saved, wantMode: 'any' })).toBe(false)
    for (const key of ['tierMin', 'packSize', 'round10', 'over100']) {
      expect(matches({ ...saved, qualifiers: { ...saved.qualifiers, [key]: 1 } }), key).toBe(false)
    }
  })

  it('opens both lists in prefix/suffix order with inline risk indicators', () => {
    openWaystones()
    const expected = ['PREFIX', 'SUFFIX'].flatMap((affix) => WAYSTONE_MODS.filter((mod) => mod.affix === affix))
    for (const tab of ['Avoid', 'Want']) {
      click(tab)
      expect(screen.queryByRole('button', { name: 'Danger' })).toBeNull()
      expect(screen.getAllByRole('button', { name: /risk -/ })).toHaveLength(expected.length)
      expect(screen.getByRole('button', { name: 'P/S' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getAllByRole('button', { expanded: true }).map((el) => el.textContent)).toEqual([
        'Prefixes',
        'Suffixes',
      ])
      const badges = screen.getAllByTitle(/^(Prefix|Suffix)$/)
      expect(badges).toHaveLength(expected.length)
      expected.forEach((mod, i) => expect(badges[i].parentElement).toHaveTextContent(formatModText(mod.text)))
    }
  })

  it.each(['danger', 'danger,affix'])('migrates %s grouping to P/S and preserves rewards and badges', (saved) => {
    localStorage.setItem('scalpel:regex:poe2:map-grouping', saved)
    openWaystones()
    click('Avoid')
    expect(localStorage.getItem('scalpel:regex:poe2:map-grouping')).toBe('affix')
    expect(screen.queryByText('Nightmare')).toBeNull()
    expect(bonuses()).toHaveLength(WAYSTONE_MODS.filter((mod) => Object.keys(mod.rewards).length).length)
    expect(screen.getAllByTitle('Prefix')).toHaveLength(WAYSTONE_MODS.filter((mod) => mod.affix === 'PREFIX').length)
    const maxRes = within(screen.getByText(/maximum Player Resistances/).parentElement!)
    expect(maxRes.getByTitle('Suffix')).toHaveTextContent('S')
    expect(maxRes.getByTitle('Base waystone bonuses')).toHaveTextContent('+10% Pack Size · +25% Waystone Drop Chance')
    const fire = within(screen.getByText(/as Extra Fire/).parentElement!)
    expect(fire.getByTitle('Prefix')).toHaveTextContent('P')
    expect(fire.getByTitle('Base waystone bonuses')).toHaveTextContent(
      '+16% Monster Effectiveness · +15% Waystone Drop Chance',
    )
    click('Want')
    click('Suffixes')
    expect(screen.queryByText(/maximum Player Resistances/)).toBeNull()
    click('Avoid')
    expect(screen.getByText(/maximum Player Resistances/)).toBeVisible()
  })

  it('respects an explicitly flat list and leaves PoE1 danger grouping alone', () => {
    localStorage.setItem('scalpel:regex:poe1:map-grouping', 'danger')
    localStorage.setItem('scalpel:regex:poe2:map-grouping', 'none')
    openWaystones()
    click('Avoid')
    expect(screen.getByRole('button', { name: 'P/S' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })).toBeVisible()
    expect(localStorage.getItem('scalpel:regex:poe1:map-grouping')).toBe('danger')
  })

  it('shows delayed risk details and dismisses them without changing the filter', () => {
    vi.useFakeTimers()
    const { ref, regex } = openWaystones()
    click('Avoid')
    const original = regex()
    const preset = ref.current!.getPresetPayload()
    const chains = screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })
    fireEvent.mouseEnter(chains)
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => vi.advanceTimersByTime(250))
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Chilled Ground can be lethal/)
    expect(chains).toHaveAccessibleDescription(/Curse immunity/)
    fireEvent.mouseLeave(chains)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.click(chains)
    expect(screen.getByRole('tooltip')).toBeVisible()
    fireEvent.keyDown(chains, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(regex()).toBe(original)
    expect(ref.current!.getPresetPayload()).toEqual(preset)
  })

  it('keeps the focused description when tabbing scrolls the list', () => {
    openWaystones()
    click('Avoid')
    const chains = screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })
    act(() => chains.focus())
    const list = chains.closest('.overflow-y-auto')!
    fireEvent.scroll(list)
    expect(chains).toHaveFocus()
    expect(chains).toHaveAccessibleDescription(/Curse immunity/)
    expect(screen.getByRole('tooltip')).toHaveAttribute('id', chains.getAttribute('aria-describedby'))
  })

  it('shows one risk tooltip when the pointer moves to another badge during keyboard focus', () => {
    vi.useFakeTimers()
    openWaystones()
    click('Avoid')
    const chains = screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })
    const crit = screen.getByRole('button', { name: /Dangerous risk .*Critical Hit Chance/ })
    act(() => chains.focus())
    fireEvent.mouseEnter(crit)
    act(() => vi.advanceTimersByTime(250))
    expect(screen.getByRole('tooltip')).toHaveTextContent(/monster accuracy/)
    expect(chains).not.toHaveAttribute('aria-describedby')
    act(() => chains.blur())
    expect(crit).toHaveAccessibleDescription(/monster accuracy/)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('returns to the focused description when the pointer leaves another badge', () => {
    vi.useFakeTimers()
    openWaystones()
    click('Avoid')
    const chains = screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })
    const crit = screen.getByRole('button', { name: /Dangerous risk .*Critical Hit Chance/ })
    act(() => chains.focus())
    fireEvent.mouseEnter(crit)
    act(() => vi.advanceTimersByTime(250))
    fireEvent.mouseLeave(crit)
    expect(chains).toHaveAccessibleDescription(/Curse immunity/)
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)

    // Hovering again must still open the other description.
    fireEvent.mouseEnter(crit)
    act(() => vi.advanceTimersByTime(250))
    expect(crit).toHaveAccessibleDescription(/monster accuracy/)

    // Escape closes the hovered description without bringing the focused one back.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('does not return to a focused badge that scrolled out of the list', () => {
    vi.useFakeTimers()
    openWaystones()
    click('Avoid')
    const chains = screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })
    const crit = screen.getByRole('button', { name: /Dangerous risk .*Critical Hit Chance/ })
    const list = chains.closest('.overflow-y-auto')!
    act(() => chains.focus())
    fireEvent.mouseEnter(crit)
    act(() => vi.advanceTimersByTime(250))
    list.getBoundingClientRect = () => new DOMRect(0, 100, 400, 300)
    crit.getBoundingClientRect = () => new DOMRect(300, 200, 32, 24)
    chains.getBoundingClientRect = () => new DOMRect(300, 0, 32, 24)
    fireEvent.scroll(list)
    expect(crit).toHaveAccessibleDescription(/monster accuracy/)
    fireEvent.mouseLeave(crit)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('lets a long explanation scroll without losing keyboard focus or closing on its own scroll', () => {
    openWaystones()
    click('Avoid')
    const chains = screen.getByRole('button', { name: /Dangerous risk .*Temporal Chains/ })
    act(() => chains.focus())
    const tip = screen.getByRole('tooltip')
    const row = new DOMRect(0, window.innerHeight / 2 - 40, window.innerWidth, 80)
    chains.parentElement!.getBoundingClientRect = () => row
    tip.getBoundingClientRect = () => new DOMRect(0, 0, 290, window.innerHeight)
    Object.defineProperties(tip, {
      scrollHeight: { value: window.innerHeight },
      clientHeight: { value: window.innerHeight / 2 },
    })
    fireEvent.resize(window)
    expect(Number.parseFloat(tip.style.maxHeight)).toBeLessThan(window.innerHeight / 2)
    fireEvent.keyDown(chains, { key: 'ArrowDown' })
    expect(tip.scrollTop).toBeGreaterThan(0)
    fireEvent.scroll(tip)
    expect(chains).toHaveFocus()
    expect(tip).toBeVisible()
    fireEvent.keyDown(chains, { key: 'ArrowUp' })
    expect(tip.scrollTop).toBe(0)
  })

  it('uses keyboard focus and stable types even with localized client text on Want', () => {
    openWaystones('tr')
    click('Want')
    const chill = screen.getByRole('button', { name: /Annoying risk .*Soğumuş Zemin/ })
    fireEvent.focus(chill)
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Temporal Chains can be lethal/)
    fireEvent.blur(chill)
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(screen.getByRole('button', { name: /Mild risk .*isabet oranı/ })).toBeVisible()
  })

  it('distinguishes the risk levels and explains build-specific exceptions', () => {
    openWaystones()
    click('Avoid')
    const recovery = screen.getByRole('button', { name: /Lethal risk .*less Recovery Rate of Life/ })
    expect(recovery.querySelectorAll('svg')).toHaveLength(2)
    fireEvent.focus(recovery)
    expect(screen.getByRole('tooltip')).toHaveTextContent(/flask charges/)
    fireEvent.blur(recovery)
    const crit = screen.getByRole('button', { name: /Dangerous risk .*Critical Hit Chance/ })
    expect(crit.querySelectorAll('svg')).toHaveLength(1)
    fireEvent.focus(crit)
    expect(screen.getByRole('tooltip')).toHaveTextContent(/monster accuracy/)
    fireEvent.blur(crit)
    fireEvent.focus(screen.getByRole('button', { name: /Annoying risk .*Stun Threshold/ }))
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Cast on Elemental Ailment/)
  })

  it('keeps unreviewed modifiers selectable with only their known bonuses', () => {
    const { regex } = openWaystones()
    click('Avoid')
    const group = within(screen.getByRole('button', { name: 'Prefixes' }).parentElement!)
    fireEvent.focus(group.getByRole('button', { name: /Unrated risk .*New affix/ }))
    expect(screen.getByRole('tooltip')).toHaveTextContent(/hasn't been rated/)
    expect(group.getByRole('button', { name: /Unrated risk .*Pending affix/ })).toBeVisible()
    expect(group.getByText('New affix')).toHaveTextContent('+5% Waystone Drop Chance')
    expect(group.getByText('Pending affix')).toHaveTextContent(/^Pending affix$/)
    fireEvent.click(group.getByText('Pending affix'))
    expect(regex()).toBe('"!pending affix"')
  })

  it('ranks contributors against the loaded minimum and keeps views out of regexes and presets', () => {
    const { ref, regex, unmount } = openWaystones()
    act(() =>
      ref.current!.applyPreset({
        id: 'p',
        generator: 'waystones',
        name: 'p',
        nightmare: false,
        regex: '',
        avoid: [],
        want: [-1591080103],
        wantValues: { [-1591080103]: 18 },
        wantMode: 'all',
        qualifiers: { packSize: 30, tierMin: 12 },
      }),
    )
    const original = regex()
    const preset = ref.current!.getPresetPayload()
    click('Avoid')
    expect(screen.queryByText(/as Extra Fire/)).toBeNull()
    click('P/S')
    click('Sort by reward')
    expect(screen.getByText('Sorted by Rewards')).toBeVisible()
    expect(screen.getByText('Other modifiers')).toBeVisible()
    expect(bonuses()[0]).toHaveTextContent('+10% Pack Size')
    click('P/S')
    expect(screen.getByText('Prefixes · by reward')).toBeVisible()
    expect(bonuses()[0]).toHaveTextContent('+9% Pack Size')
    click(/Want/)
    expect(screen.getByText('18')).toBeVisible()
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(regex()).toBe(original)
    expect(ref.current!.getPresetPayload()).toEqual(preset)
    unmount()
    const reopened = openWaystones()
    click(/Want/)
    expect(screen.getByText('Prefixes · by reward')).toBeVisible()
    expect(reopened.regex()).toBe(original)
    expect(localStorage.getItem('scalpel:regex:poe1:map-grouping')).toBeNull()
    expect(localStorage.getItem('scalpel:regex:poe1:reward-sort')).toBeNull()
  })

  it('sorts by the sum without minimums and keeps the roll editor and danger tag on the selected mod', () => {
    const { ref, regex, tags } = openWaystones()
    click('Avoid')
    click('P/S')
    click('Sort by reward')
    expect(bonuses()[0]).toHaveTextContent('+25% Monster Rarity · +20% Waystone Drop Chance')
    fireEvent.click(screen.getByText(/increased Monster Damage/))
    const anyRoll = regex()
    fireEvent.click(screen.getByText('5-24'))
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '17' } })
    fireEvent.blur(input)
    expect(regex()).not.toBe(anyRoll)
    click('P/S')
    expect(screen.getByText('17')).toBeVisible()
    expect(ref.current!.getPresetPayload()).toMatchObject({ avoid: [457744569], avoidValues: { 457744569: 17 } })
    expect(tags()).toEqual([expect.objectContaining({ color: DANGER_COLORS.dangerous, sourceId: 457744569 })])
    click('Want')
    expect(screen.queryByText(/increased Monster Damage/)).toBeNull()
  })

  it('searches bonuses alongside Turkish hints and the original English text', () => {
    openWaystones('tr')
    click('Want')
    click('Search')
    const search = screen.getByPlaceholderText(/Search mods/)
    fireEvent.change(search, { target: { value: 'kanama effectiveness' } })
    expect(screen.getByText(/kanama uygulama/)).toBeVisible()
    expect(bonuses()).toHaveLength(1)
    expect(bonuses()[0]).toHaveTextContent('+13% Monster Effectiveness')
    fireEvent.change(search, { target: { value: 'increased monster damage rarity' } })
    expect(screen.getByText(/Canavar Hasarında/)).toBeVisible()
    expect(bonuses()).toHaveLength(1)
    expect(bonuses()[0]).toHaveTextContent('+25% Monster Rarity')
  })
})
