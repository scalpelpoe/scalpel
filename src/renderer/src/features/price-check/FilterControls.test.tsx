// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ExactChip, ItemFilterChips, StatRangeButtons } from './FilterControls'
import type { StatFilter } from './types'

afterEach(cleanup)

function row(id: string, text: string, props: Partial<StatFilter> = {}): StatFilter {
  return { id, text, type: id.split('.')[0], value: null, min: null, max: null, enabled: false, ...props }
}

function Controls({ initial }: { initial: StatFilter[] }): JSX.Element {
  const [filters, setFilters] = useState(initial)
  return (
    <>
      <StatRangeButtons filters={filters} setFilters={setFilters} />
      <ItemFilterChips filters={filters} setFilters={setFilters} />
      <output>{JSON.stringify(filters)}</output>
    </>
  )
}

describe('price-check filter controls', () => {
  it('keeps active tags visible and cycles both item level and yes/no chips in place', () => {
    const { getByRole, queryByText } = render(
      <Controls
        initial={[
          row('misc.corrupted', 'Corrupted', { chipState: 'no' }),
          row('misc.ilvl', 'iLvl 82', { value: 82 }),
          row('socket.links', '6 Links', { enabled: true }),
          row('misc.rarity', 'Rare'),
        ]}
      />,
    )
    const disclosure = getByRole('button', { name: /Item filters/ })
    expect(disclosure.getAttribute('aria-expanded')).toBe('false')
    expect(queryByText('No')).toBeTruthy()
    expect(queryByText('6 Links')).toBeTruthy()
    expect(queryByText('iLvl 82')).toBeNull()
    fireEvent.click(disclosure)
    expect(disclosure.getAttribute('aria-expanded')).toBe('true')
    const ilvl = getByRole('button', { name: /iLvl/ })
    fireEvent.click(ilvl)
    expect(queryByText('Min')).toBeTruthy()
    fireEvent.click(ilvl)
    fireEvent.click(getByRole('button', { name: /Corrupted/ }))
    fireEvent.click(getByRole('button', { name: '6 Links' }))
    fireEvent.click(disclosure)
    expect(queryByText('Max')).toBeTruthy()
    expect(queryByText('Corrupted')).toBeNull()
    expect(queryByText('6 Links')).toBeNull()
    expect(JSON.parse(getByRole('status').textContent!)[1]).toMatchObject({ enabled: true, min: null, max: 82 })
  })

  it('keeps augmentable sockets in view while they are off', () => {
    const { getByRole, queryByText } = render(
      <Controls
        initial={[
          row('socket.rune_sockets', '2 Augmentable Sockets', { value: 2, min: 2 }),
          row('misc.corrupted', 'Corrupted', { chipState: 'no' }),
          row('misc.rarity', 'Rare'),
        ]}
      />,
    )
    expect(queryByText('Rare')).toBeNull()
    fireEvent.click(getByRole('button', { name: '2 Augmentable Sockets' }))
    expect(JSON.parse(getByRole('status').textContent!)[0]).toMatchObject({ enabled: true, min: 2 })
  })

  it('keeps a collapsed chip while hovered so it can cycle past off, then hides it', () => {
    const { getByRole, queryByRole } = render(
      <Controls
        initial={[
          row('misc.corrupted', 'Corrupted', { chipState: 'no' }),
          row('misc.mirrored', 'Mirrored'),
          row('misc.veiled', 'Veiled'),
        ]}
      />,
    )
    const chip = (): HTMLElement => getByRole('button', { name: /Corrupted/ })
    const state = (): unknown => JSON.parse(getByRole('status').textContent!)[0].chipState
    fireEvent.mouseEnter(chip().parentElement!)
    fireEvent.click(chip())
    expect(state()).toBeUndefined()
    fireEvent.click(chip())
    expect(state()).toBe('yes')
    fireEvent.click(chip())
    fireEvent.click(chip())
    expect(state()).toBeUndefined()
    fireEvent.mouseLeave(chip().parentElement!)
    expect(queryByRole('button', { name: /Corrupted/ })).toBeNull()
  })

  it('adjusts only checked bounds and leaves the item roll available to Exact', () => {
    const { getByRole, getByText } = render(
      <Controls
        initial={[
          row('pseudo.res', 'Total resistance', { value: 118, min: 100, enabled: true }),
          row('explicit.life', 'Life', { value: 80, min: 70 }),
          row('misc.gem_level', 'Gem Level', { type: 'gem', value: 20, min: 20, enabled: true }),
        ]}
      />,
    )
    const mins = (): number[] => JSON.parse(getByRole('status').textContent!).map((f: StatFilter) => f.min)
    fireEvent.click(getByText('−10%'))
    expect(mins()).toEqual([90, 70, 20])
    fireEvent.click(getByText('+10%'))
    expect(mins()).toEqual([99, 70, 20])
    fireEvent.click(getByText('Exact'))
    expect(mins()[0]).toBe(118)
  })

  it('offers Exact as a chip that lights up once every checked stat is on its roll', () => {
    function Chip(): JSX.Element {
      const [filters, setFilters] = useState([row('explicit.life', 'Life', { value: 80, min: 70, enabled: true })])
      return <ExactChip filters={filters} setFilters={setFilters} />
    }
    const chip = render(<Chip />).getByRole('button', { name: 'Exact Values' })
    expect(chip.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-pressed')).toBe('true')
  })

  it('has no Exact chip when nothing has a roll', () => {
    const { queryByRole } = render(
      <ExactChip filters={[row('misc.ilvl', 'iLvl', { value: 82 })]} setFilters={() => {}} />,
    )
    expect(queryByRole('button')).toBeNull()
  })

  it('disables the steps when the only selected stat is a skill level', () => {
    const { getByText } = render(
      <Controls
        initial={[
          row('skill.a', 'Grants Level 18 Skill', { value: 18, min: 18, enabled: true }),
          row('explicit.life', 'Life', { value: 120, min: 120 }),
        ]}
      />,
    )
    expect(getByText('−10%').hasAttribute('disabled')).toBe(true)
    expect(getByText('+10%').hasAttribute('disabled')).toBe(true)
  })
})
