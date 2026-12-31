import type { Meta, StoryObj } from '@storybook/react-vite'
import { TradeLoginCard } from './TradeLoginCard'

/** Shown when the trade API refuses a search as too complex for a guest. */
const meta: Meta<typeof TradeLoginCard> = {
  title: 'PriceCheck/TradeLoginCard',
  component: TradeLoginCard,
}
export default meta

export const Default: StoryObj<typeof TradeLoginCard> = {
  render: () => (
    <div className="w-[420px] bg-neutral-900 rounded p-[14px]">
      <TradeLoginCard onLogin={() => {}} />
    </div>
  ),
}
