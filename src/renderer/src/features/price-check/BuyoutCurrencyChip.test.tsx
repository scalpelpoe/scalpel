// @vitest-environment jsdom
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { BuyoutCurrencyChip } from './BuyoutCurrencyChip'
import type { PriceOption } from './search-settings'

/** Labels seen over `clicks` clicks, starting with the opening one. */
function labels(version: 1 | 2, defaultValue: PriceOption, clicks: number, start = defaultValue): (string | null)[] {
  function Host(): JSX.Element {
    const [value, setValue] = useState(start)
    return <BuyoutCurrencyChip version={version} value={value} defaultValue={defaultValue} onChange={setValue} />
  }
  const button = render(<Host />).container.querySelector('button')!
  const shown = (): string | null => button.querySelector('[aria-hidden="false"]')!.textContent
  const seen = [shown()]
  for (let i = 0; i < clicks; i++) {
    fireEvent.click(button)
    seen.push(shown())
  }
  return seen
}

describe('BuyoutCurrencyChip', () => {
  it('cycles the PoE2 currencies and wraps', () => {
    expect(labels(2, 'exalted_divine', 6)).toEqual(['Ex/Div', 'Ex/Div/Chaos', 'All', 'Ex', 'Chaos', 'Div', 'Ex/Div'])
  })

  it('cycles the PoE1 currencies and wraps', () => {
    expect(labels(1, 'chaos_divine', 3)).toEqual(['Chaos/Div', 'Chaos', 'Div', 'Chaos/Div'])
  })

  it("starts from the user's default", () => {
    expect(labels(2, 'divine', 1)).toEqual(['Div', 'Ex/Div'])
  })

  it('keeps a default outside the common set in the cycle', () => {
    expect(labels(1, 'mirror', 4)).toEqual(['Mirror of Kalandra', 'Chaos/Div', 'Chaos', 'Div', 'Mirror of Kalandra'])
  })

  it('returns to the cycle from a currency picked in the Settings dropdown', () => {
    expect(labels(2, 'exalted_divine', 1, 'annul')).toEqual(['Orb of Annulment', 'Ex/Div'])
  })
})
