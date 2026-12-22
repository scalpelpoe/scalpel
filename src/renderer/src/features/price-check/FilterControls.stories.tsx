import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { StatRangeButtons } from './FilterControls'
import type { StatFilter } from './types'

const life: StatFilter = {
  id: 'explicit.life',
  type: 'explicit',
  text: '+120 to maximum Life',
  value: 120,
  min: 108,
  max: null,
  enabled: true,
}

/** The price-check footer row: collapse toggle on the left, range steps on the right. */
function Footer({ toggle }: { toggle?: string }): JSX.Element {
  const [filters, setFilters] = useState([life])
  return (
    <div className="bg-black/20" style={{ width: 385 }}>
      <div className="flex items-center gap-2 px-3 min-h-7 empty:hidden">
        {toggle && (
          <div className="flex flex-1 items-center gap-[6px] py-[6px] cursor-pointer select-none">
            <span className="text-[10px] text-text-dim">&#9654;</span>
            <span className="text-[11px] text-text-dim">{toggle}</span>
          </div>
        )}
        <StatRangeButtons filters={filters} setFilters={setFilters} />
      </div>
    </div>
  )
}

const meta: Meta<typeof Footer> = { title: 'PriceCheck/StatRangeButtons', component: Footer }
export default meta

type Story = StoryObj<typeof Footer>

export const WithMoreFilters: Story = { args: { toggle: '4 more filters' } }
export const NoHiddenFilters: Story = {}
