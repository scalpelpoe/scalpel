// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { getSearchTint, StatFilterRow } from './StatFilterRow'
import type { StatFilter } from './types'

const ORANGE = '#ff9800'
const RED = '#ef5350'

describe('getSearchTint', () => {
  it('returns null (white) for a search value inside the base roll range', () => {
    expect(getSearchTint(50, null, { min: 40, max: 60 }, 'Unique', 'explicit')).toBeNull()
    expect(getSearchTint(null, 60, { min: 40, max: 60 }, 'Unique', 'explicit')).toBeNull()
  })

  it('oranges a positive over-roll within ~22% of the max', () => {
    // 60 max -> vaal max round(60*1.22)=73. 70 is outside [40,60] but within the vaal band.
    expect(getSearchTint(null, 70, { min: 40, max: 60 }, 'Unique', 'explicit')).toBe(ORANGE)
  })

  it('reds a positive value beyond the vaal band', () => {
    expect(getSearchTint(null, 100, { min: 40, max: 60 }, 'Unique', 'explicit')).toBe(RED)
  })

  // ─── Negative (inverted) ranges: "fewer enemies to be Surrounded" -4..-2 ────
  // PoE2 (like PoE1) can over-roll a unique affix ~22% past its base range, so a
  // -4 base perfect roll over-rolls to -5. The band must widen outward, not shrink.

  it('returns null (white) for the negative base perfect roll -4 in range -4..-2', () => {
    expect(getSearchTint(null, -4, { min: -4, max: -2 }, 'Unique', 'explicit')).toBeNull()
  })

  it('oranges a -5 over-roll of a -4..-2 range (vaal-reachable, not impossible)', () => {
    // -4 min -> vaal min round(-4 - 0.22*4) = round(-4.88) = -5, so -5 is the edge of the band.
    expect(getSearchTint(null, -5, { min: -4, max: -2 }, 'Unique', 'explicit')).toBe(ORANGE)
  })

  it('reds a -6 search on a -4..-2 range (beyond what corruption can reach)', () => {
    expect(getSearchTint(null, -6, { min: -4, max: -2 }, 'Unique', 'explicit')).toBe(RED)
  })

  it('does not tint non-unique items or non-affix rows', () => {
    expect(getSearchTint(null, -6, { min: -4, max: -2 }, 'Rare', 'explicit')).toBeNull()
    expect(getSearchTint(null, -6, { min: -4, max: -2 }, 'Unique', 'pseudo')).toBeNull()
    expect(getSearchTint(null, -6, undefined, 'Unique', 'explicit')).toBeNull()
  })
})

describe('stat filter row', () => {
  const baseFilter: StatFilter = {
    id: 'explicit.stat_crit_multi',
    text: '+38% to Global Critical Strike Multiplier',
    value: 38,
    min: 35,
    max: null,
    enabled: true,
    type: 'explicit',
  }

  it('shows the rolls behind a summed row without hovering', () => {
    // jsdom can't measure text, which the chip does to fit beside the label.
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    const mergedRolls = [
      { value: 178, tier: 1 },
      { value: 71, tier: 2 },
    ]
    const { container, getByText } = renderRow({ mergedRolls })
    expect(container.textContent).toContain('T1178 + T271')
    // Each tier sits in the same accent box as on a row with a single roll.
    for (const tier of ['T1', 'T2']) expect(getByText(tier).style.background).toBe('var(--accent)')
    expect(renderRow().container.textContent).not.toContain('T1')
  })

  function renderRow(overrides: Partial<StatFilter> = {}, fadeUnchecked = true) {
    return render(
      <StatFilterRow
        f={{ ...baseFilter, ...overrides }}
        fadeUnchecked={fadeUnchecked}
        i={0}
        rowIdx={0}
        toggleFilter={() => {}}
        updateFilterMin={() => {}}
        updateFilterMax={() => {}}
        itemRarity="Rare"
        onRowContextMenu={() => {}}
      />,
    )
  }

  /** Drag the max box right by 6px and return the first value it emits. */
  function firstMaxScrub(overrides: Partial<StatFilter> = {}): number {
    const updateFilterMax = vi.fn()
    const f = { ...baseFilter, ...overrides }
    const row = render(
      <StatFilterRow
        f={f}
        i={0}
        rowIdx={0}
        toggleFilter={() => {}}
        updateFilterMin={() => {}}
        updateFilterMax={updateFilterMax}
        itemRarity="Rare"
        onRowContextMenu={() => {}}
      />,
    )
    fireEvent.mouseDown(row.getByRole('button', { name: /max/i }), { clientX: 100 })
    fireEvent.mouseMove(window, { clientX: 106 })
    fireEvent.mouseUp(window)
    row.unmount()
    return Number(updateFilterMax.mock.calls[0][1])
  }

  it('scrubs an empty max from the current roll', () => {
    // 6px at magnitude 38 moves 2 steps.
    expect(firstMaxScrub()).toBe(40)
    expect(firstMaxScrub({ value: 6.5, min: 5.8 })).toBeCloseTo(6.9)
    expect(firstMaxScrub({ value: -38, min: null })).toBe(-36)
  })

  it('scrubs an empty max from the min when it is above the roll', () => {
    expect(firstMaxScrub({ min: 50 })).toBe(52)
  })

  it('scrubs a set max from its own value', () => {
    expect(firstMaxScrub({ max: 60 })).toBe(62)
  })

  it('does not dim the controls of an unchecked filter', () => {
    const unchecked = renderRow({ enabled: false })
    const checkbox = unchecked.getByRole('checkbox')
    expect(checkbox.parentElement?.style.opacity).toBe('')
    expect(checkbox).not.toBeChecked()
    unchecked.unmount()
  })

  it('keeps the modifier color when fading is turned off', () => {
    const checked = renderRow()
    const color = checked.getByText(baseFilter.text).parentElement!.style.color
    expect(color).not.toBe('')
    checked.unmount()
    const unchecked = renderRow({ enabled: false }, false)
    expect(unchecked.getByText(baseFilter.text).parentElement!.style.color).toBe(color)
  })

  it('shows the source symbol without hovering the row (#565)', () => {
    // The tier chip is hover-gated; the source badge must not be.
    const { container } = renderRow({ modSource: 'shaper' })
    expect(container.querySelector('img[title="Shaper mod"]')).not.toBeNull()
  })

  it('labels delve and temple with their own source', () => {
    expect(renderRow({ modSource: 'delve' }).container.querySelector('img[title="Delve-only mod"]')).not.toBeNull()
    expect(renderRow({ modSource: 'temple' }).container.querySelector('img[title="Temple mod"]')).not.toBeNull()
  })

  it('renders no symbol for an ordinary affix', () => {
    expect(renderRow().container.querySelector('img')).toBeNull()
  })
})
