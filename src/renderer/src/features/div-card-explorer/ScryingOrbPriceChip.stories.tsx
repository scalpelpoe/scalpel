import type { Meta, StoryObj } from '@storybook/react-vite'
import { ScryingOrbPriceChip } from './ScryingOrbPriceChip'

/** ScryingOrbPriceChip sits in the bottom-right corner of each Div Card Explorer map
 *  row: the orb inline with poe.ninja's price for that area's Scrying Orb,
 *  promoted to divines once it clears one. Prices and divine rate below are
 *  Covens snapshots. */
const meta: Meta<typeof ScryingOrbPriceChip> = {
  title: 'Div Card Explorer / ScryingOrbPriceChip',
  component: ScryingOrbPriceChip,
  decorators: [
    (Story) => (
      <div className="bg-bg-card rounded relative w-[240px] h-[64px]">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof ScryingOrbPriceChip>

export const Chaos: Story = {
  args: { area: 'Dunes', chaosValue: 8, divineRate: 172 },
}

export const Divine: Story = {
  args: { area: 'Necropolis', chaosValue: 1393, divineRate: 172 },
  parameters: { docs: { description: { story: 'Over one divine: shown in divines.' } } },
}

export const Unpriced: Story = {
  args: { area: 'Colonnade', chaosValue: undefined, divineRate: 172 },
  parameters: {
    docs: { description: { story: 'No ninja line for the area: nothing is drawn.' } },
  },
}
