// @vitest-environment jsdom
import { createRef } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

  it('opens both lists in the original prefix/suffix order until danger grouping is enabled', () => {
    openWaystones()
    const expected = ['PREFIX', 'SUFFIX'].flatMap((affix) => WAYSTONE_MODS.filter((mod) => mod.affix === affix))
    for (const tab of ['Avoid', 'Want']) {
      click(tab)
      expect(screen.getByTitle(/estimated danger/)).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByRole('button', { name: 'P/S' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getAllByRole('button', { expanded: true }).map((el) => el.textContent)).toEqual([
        'Prefixes',
        'Suffixes',
      ])
      const badges = screen.getAllByTitle(/^(Prefix|Suffix)$/)
      expect(badges).toHaveLength(expected.length)
      expected.forEach((mod, i) => expect(badges[i].parentElement).toHaveTextContent(formatModText(mod.text)))
    }
    click('Danger')
    expect(screen.getByText('Lethal prefixes')).toBeVisible()
  })

  it('shows rewards and affixes and reverses the danger order on Want', () => {
    localStorage.setItem('scalpel:regex:poe2:map-grouping', 'danger')
    openWaystones()
    click('Avoid')
    expect(screen.getByTitle(/estimated danger/)).toHaveAttribute('aria-pressed', 'true')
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
    const headings = () => screen.getAllByRole('button', { expanded: true }).map((el) => el.textContent)
    expect(headings()).toEqual(['Lethal', 'Dangerous', 'Annoying', 'Mild', 'Unrated'])
    click('Want')
    expect(headings()).toEqual(['Mild', 'Annoying', 'Dangerous', 'Lethal', 'Unrated'])
    click('P/S')
    expect(screen.getByText('Lethal prefixes')).toBeVisible()
    click('Lethal suffixes')
    expect(screen.queryByText(/maximum Player Resistances/)).toBeNull()
    click('Avoid')
    expect(screen.getByText(/maximum Player Resistances/)).toBeVisible()
  })

  it('rates individual rolls and flags risky combinations without requiring a selection', () => {
    const { ref, regex } = openWaystones()
    click('Avoid')
    const group = (name: string) => within(screen.getByRole('button', { name }).parentElement!)
    expect(screen.queryByText(/if both slows apply/)).toBeNull()
    click('Danger')
    expect(group('Lethal suffixes').getByText(/less Recovery Rate of Life/)).toHaveTextContent(/flask charges/)
    expect(group('Dangerous prefixes').getByText(/increased Critical Hit Chance/)).toHaveTextContent(/elemental damage/)
    const chains = group('Dangerous suffixes').getByText(/Cursed with Temporal Chains/)
    expect(chains).toHaveTextContent(/lethal with Chilled Ground/)
    expect(group('Annoying suffixes').getByText(/patches of Chilled Ground/)).toHaveTextContent(
      /lethal with Temporal Chains/,
    )
    const mild = group('Mild suffixes')
    expect(mild.getByText(/less effect of Curses/)).toHaveTextContent(/rely on curses/)
    expect(mild.getByText(/reduced Extra Damage/)).toHaveTextContent(/rely on critical hits/)
    fireEvent.click(chains)
    const selected = regex()
    const preset = ref.current!.getPresetPayload()
    click('Danger')
    expect(screen.queryByText(/if both slows apply/)).toBeNull()
    expect(regex()).toBe(selected)
    expect(ref.current!.getPresetPayload()).toEqual(preset)
  })

  it('attaches warnings to the same modifiers on Want with localized client text', () => {
    openWaystones('tr')
    click('Want')
    click('Danger')
    expect(screen.getByText(/Soğumuş Zemin/)).toHaveTextContent(/lethal with Temporal Chains/)
    expect(screen.getByText(/Şoklanmış Zemin/)).toHaveTextContent(/monsters with increased damage/)
    expect(screen.getByText(/maksimum oyuncu dirençleri/)).toHaveTextContent(/Elemental penetration/)
  })

  it('keeps unreviewed modifiers selectable with only their known bonuses', () => {
    const { regex } = openWaystones()
    click('Avoid')
    click('Danger')
    const group = within(screen.getByRole('button', { name: 'Unrated prefixes' }).parentElement!)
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
    click('Danger')
    click('Sort by reward')
    expect(screen.getByText('Lethal · by reward')).toBeVisible()
    expect(bonuses()[0]).toHaveTextContent('+10% Pack Size')
    click('Danger')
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
    click('Danger')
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
