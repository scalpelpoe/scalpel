// @vitest-environment jsdom
import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegexPreset } from '@shared/types'
import type { GeneratorHandle } from './generator-types'
import { MapsGenerator } from './MapsGenerator'

function sortByReward() {
  fireEvent.click(screen.getByText(/^Avoid/))
  fireEvent.click(screen.getByText('Sort by reward'))
}

function preset(qualifiers: RegexPreset['qualifiers'], extra: Partial<RegexPreset> = {}): RegexPreset {
  return { id: 'p', name: 'p', regex: '', avoid: [], want: [], wantMode: 'any', qualifiers, nightmare: true, ...extra }
}

function openMaps() {
  const ref = createRef<GeneratorHandle>()
  const onRegexChange = vi.fn<(regex: string) => void>()
  render(
    <MapsGenerator
      ref={ref}
      onRegexChange={onRegexChange}
      onAutoTagsChange={vi.fn()}
      sharedSaveChip={null}
      sharedLoadChip={null}
      sharedNewChip={null}
      sharedSavePanel={null}
      sharedSavedPresets={null}
    />,
  )
  return { ref, regex: () => onRegexChange.mock.lastCall![0] }
}

// PoE ANDs quoted search terms. Each term matches individual lines, and ! negates a term.
function matchesMap(regex: string, currency: number, rarity: number, mod = '') {
  const lines = [`More Currency: +${currency}% (augmented)`, `Item Rarity: +${rarity}% (augmented)`, mod]
  return [...regex.matchAll(/"(!?)([^"]+)"/g)].every(
    ([, negate, pattern]) => lines.some((line) => new RegExp(pattern, 'i').test(line)) !== Boolean(negate),
  )
}

describe('Maps reward sort', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('api', { onRateLimit: () => () => {} })
  })

  it('matches both inclusive totals, ranks contributors and lets the player veto one', () => {
    const { ref, regex } = openMaps()
    act(() => ref.current!.applyPreset(preset({ morecurrency: 90, rarity: 70 })))
    sortByReward()
    expect(ref.current!.getPresetPayload()).toMatchObject({
      qualifiers: { morecurrency: 90, rarity: 70 },
      avoid: [],
      want: [],
    })
    expect(screen.getAllByRole('checkbox')[0]).toHaveTextContent('Debuffs on Monsters expire')
    expect(matchesMap(regex(), 90, 70)).toBe(true)
    expect(matchesMap(regex(), 89, 100)).toBe(false)
    expect(matchesMap(regex(), 100, 69)).toBe(false)
    expect(matchesMap(regex(), 125, 108)).toBe(true)

    const block = screen.getByRole('checkbox', { name: /Chance to Block Attack Damage.*47% More Currency/ })
    fireEvent.click(block)
    expect(matchesMap(regex(), 94, 72, 'Monsters have +50% Chance to Block Attack Damage')).toBe(false)
    expect(matchesMap(regex(), 94, 72, 'Debuffs on Monsters expire 100% faster')).toBe(true)
    expect(ref.current!.getPresetPayload().avoid).toEqual([-1940135977])
    fireEvent.keyDown(block, { key: ' ' })
    expect(matchesMap(regex(), 94, 72, 'Monsters have +50% Chance to Block Attack Damage')).toBe(true)
  })

  it('uses custom minimums and preserves existing preset constraints when ranking', () => {
    const { ref, regex } = openMaps()
    const p = preset(
      { morescarabs: 43, quality: 18 },
      { avoid: [1305115176], want: [583869527], wantMode: 'all', nightmare: false },
    )
    act(() => ref.current!.applyPreset(p))
    const original = regex()
    sortByReward()
    expect(regex()).toBe(original)
    expect(ref.current!.getPresetPayload()).toMatchObject({
      qualifiers: p.qualifiers,
      avoid: p.avoid,
      want: p.want,
      wantMode: 'all',
      nightmare: false,
    })
    // Threads mods are Nightmare-only; sorting leaves the Nightmare toggle as the player set it.
    fireEvent.click(screen.getByTitle(/List Nightmare mods/))
    expect(screen.getAllByRole('checkbox')[0]).toHaveTextContent('More Threads')
    fireEvent.click(screen.getByRole('button', { name: /Want/ }))
    expect(screen.getByRole('checkbox', { name: /increased Magic Monsters/ })).toHaveTextContent('Pack Size')
  })

  it('ranks the ungrouped list by total rewards without minimums and leaves the qualifiers alone', () => {
    const { ref, regex } = openMaps()
    const original = regex()
    fireEvent.click(screen.getByText(/^Avoid/))
    fireEvent.click(screen.getByRole('button', { name: 'Danger' }))
    expect(screen.getByText('All modifiers')).toBeVisible()
    fireEvent.click(screen.getByText('Sort by reward'))
    expect(screen.getByText('Sorted by Rewards')).toBeVisible()
    expect(screen.queryByText('All modifiers')).toBeNull()
    expect(ref.current!.getPresetPayload().qualifiers).toEqual({})
    expect(regex()).toBe(original)
    fireEvent.click(screen.getByText('Sort by reward'))
    expect(screen.queryByText('Sorted by Rewards')).toBeNull()
    expect(screen.getByText('All modifiers')).toBeVisible()
  })

  it('orders rows inside each group when grouped, so danger tiers stay visible', () => {
    const { regex } = openMaps()
    const original = regex()
    fireEvent.click(screen.getByText(/^Avoid/))
    fireEvent.click(screen.getByRole('button', { name: 'P/S' }))
    // The grouping chips stay put while sorting; nothing hides or moves.
    fireEvent.click(screen.getByText('Sort by reward'))
    expect(screen.getByRole('button', { name: 'Danger' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'P/S' })).toHaveAttribute('aria-pressed', 'true')
    // Danger is the outer level: Lethal's half comes before Dangerous's.
    const headers = screen.getAllByText(/ · by reward$/).map((h) => h.textContent)
    expect(headers.indexOf('Lethal suffixes · by reward')).toBeLessThan(
      headers.indexOf('Dangerous prefixes · by reward'),
    )
    expect(headers.indexOf('Lethal suffixes · by reward')).toBeGreaterThanOrEqual(0)
    expect(screen.queryByText('Sorted by Rewards')).toBeNull()
    expect(regex()).toBe(original)
  })

  it('sorts the Want list by reward with the same toggle as Avoid', () => {
    const { ref, regex } = openMaps()
    act(() => ref.current!.applyPreset(preset({ morecurrency: 90, rarity: 70 })))
    const original = regex()
    fireEvent.click(screen.getByRole('button', { name: /Want/ }))
    fireEvent.click(screen.getByText('Sort by reward'))
    expect(screen.getByText('Beneficial · by reward')).toBeVisible()
    expect(regex()).toBe(original)

    fireEvent.click(screen.getByText(/^Avoid/))
    expect(screen.getByText('Lethal · by reward')).toBeVisible()
    fireEvent.click(screen.getByText('Sort by reward'))
    fireEvent.click(screen.getByRole('button', { name: /Want/ }))
    expect(screen.getByText('Beneficial')).toBeVisible()
    expect(screen.queryByText('Beneficial · by reward')).toBeNull()
  })
})

describe('Maps collapsed panels', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('api', { onRateLimit: () => () => {} })
  })

  it('hides a closed panel so its controls leave the Tab order', () => {
    openMaps()
    const panelOf = (el: HTMLElement) => el.closest('.overflow-hidden') as HTMLElement
    const search = panelOf(screen.getByPlaceholderText(/Search mods/))
    const tradeOptions = panelOf(screen.getByText('Originator'))
    expect(search.style.visibility).toBe('hidden')
    expect(tradeOptions.style.visibility).toBe('hidden')
    // Out of the accessibility tree, so neither Tab nor a screen reader lands on it.
    expect(screen.queryByRole('button', { name: 'Originator' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(search.style.visibility).toBe('visible')
  })
})

describe('Maps Nightmare filter', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('api', { onRateLimit: () => () => {} })
  })

  const SYNTHESIS_BOSS = -2064669900 // Nightmare-only: "Map Boss is accompanied by a Synthesis Boss"

  it('keeps a checked Nightmare mod listed when Nightmare mods are hidden', () => {
    const { ref, regex } = openMaps()
    act(() => ref.current!.applyPreset(preset({}, { avoid: [SYNTHESIS_BOSS], nightmare: false })))
    fireEvent.click(screen.getByText(/^Avoid/))

    const row = screen.getByRole('checkbox', { name: /Synthesis Boss/ })
    expect(row).toHaveAttribute('aria-checked', 'true')
    expect(regex()).toContain('cco')
    // Only the checked one comes back; the rest of the Nightmare pool stays hidden.
    expect(screen.queryByRole('checkbox', { name: /Shaper-Touched/ })).toBeNull()

    // Unchecking it from the list drops it from the regex, and it leaves the list.
    fireEvent.click(row)
    expect(regex()).not.toContain('cco')
    expect(screen.queryByRole('checkbox', { name: /Synthesis Boss/ })).toBeNull()
  })
})
