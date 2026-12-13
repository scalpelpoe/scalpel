import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilterChip } from '@renderer/components/primitives/FilterChip'
import { BuyoutCurrencyChip } from './BuyoutCurrencyChip'
import type { PriceOption } from './search-settings'

const meta: Meta<typeof BuyoutCurrencyChip> = {
  title: 'Price Check / BuyoutCurrencyChip',
  component: BuyoutCurrencyChip,
}
export default meta

type Story = StoryObj<typeof BuyoutCurrencyChip>

/** In the chip row it sits in, beside its neighbours. */
function ChipRow({ version, defaultValue }: { version: 1 | 2; defaultValue: PriceOption }): JSX.Element {
  const [value, setValue] = useState(defaultValue)
  return (
    <div className="flex gap-[6px] flex-wrap" style={{ width: 420 }}>
      <FilterChip label="Exact Values" active={false} />
      <FilterChip label="Base" active />
      <BuyoutCurrencyChip version={version} value={value} defaultValue={defaultValue} onChange={setValue} />
      <FilterChip label="Settings" active={false} />
    </div>
  )
}

export const Poe2: Story = { render: () => <ChipRow version={2} defaultValue="exalted_divine" /> }

export const Poe1: Story = { render: () => <ChipRow version={1} defaultValue="chaos_divine" /> }

export const UncommonDefault: Story = { render: () => <ChipRow version={1} defaultValue="mirror" /> }
