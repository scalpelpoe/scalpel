import type { Meta, StoryObj } from '@storybook/react-vite'
import { PoeVersionProvider } from '../../shared/poe-version-context'
import { ExchangeRateChip } from './ExchangeRateChip'

const meta: Meta<typeof ExchangeRateChip> = {
  title: 'Price Check / ExchangeRateChip',
  component: ExchangeRateChip,
}
export default meta

type Story = StoryObj<typeof ExchangeRateChip>

export const Poe2Rotating: Story = {
  args: {
    rates: [
      { currency: 'exalted', perDivine: 92.89 },
      { currency: 'chaos', perDivine: 20.55 },
    ],
  },
  render: (args) => (
    <PoeVersionProvider version={2}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', width: 240, height: 240, alignItems: 'flex-start' }}>
        <ExchangeRateChip {...args} />
      </div>
    </PoeVersionProvider>
  ),
}

export const Poe1Static: Story = {
  args: { rates: [{ currency: 'chaos', perDivine: 220 }] },
  render: (args) => (
    <PoeVersionProvider version={1}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', width: 240, height: 240, alignItems: 'flex-start' }}>
        <ExchangeRateChip {...args} />
      </div>
    </PoeVersionProvider>
  ),
}
