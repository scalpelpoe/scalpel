import type { Meta, StoryObj } from '@storybook/react-vite'
import itemArt from '@scalpel/item-data/poe1.json'
import type { LiveHit } from '@shared/contracts/trade-link'
import { LiveHitCard } from './LiveHitCard'
import { testHit } from './test-hit'

/** A new live-search result, as the in-game notification shows it.
 *  The buttons are safe to click: the preview stubs the calls. */
const meta: Meta<typeof LiveHitCard> = {
  title: 'Overlay / Live Hit Card',
  component: LiveHitCard,
  args: { onAct: () => {}, onOpen: async () => true, onDismiss: () => {} },
  decorators: [
    // The notification window's width. In the overlay's list it is narrower: see Live Search Hits.
    (Story) => (
      <div className="w-[300px]">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof LiveHitCard>

const art = (name: string): string | null => (itemArt as Record<string, string>)[name] ?? null

const INSTANT: LiveHit = testHit({
  art: art('Two-Stone Ring'),
  matched: [
    { text: '+16% to Fire and Cold Resistances', kind: 'implicit' },
    { text: '+92 to maximum Life', kind: 'explicit' },
    { text: '+41% to Lightning Resistance', kind: 'fractured' },
  ],
})

export const Instant: Story = { args: { hit: INSTANT } }

export const InPerson: Story = {
  args: {
    hit: testHit({
      name: 'Headhunter',
      baseType: 'Leather Belt',
      rarity: 'Unique',
      art: art('Headhunter'),
      instant: false,
      price: { amount: 45, currency: 'divine' },
    }),
  },
}

export const LoggedOut: Story = { args: { hit: { ...INSTANT, loggedIn: false } } }

export const LongName: Story = {
  args: {
    hit: {
      ...INSTANT,
      name: "Superior Synthesised Elder's Exceptionally Long Winded Talisman of the Order",
      baseType: 'Blood-soaked Two-Stone Ring of an Unusually Verbose Craftsman From Kalandra',
      price: { amount: 12500, currency: 'chaos' },
      matched: Array.from({ length: 9 }, (_, i) => ({
        text: `${20 + i}% increased Damage with Hits and Ailments against Enemies affected by at least one Curse or Mark of your own`,
        kind: 'explicit',
      })),
    },
  },
}

/** Click Open in trade: the message covers the matched lines, and the card keeps its height. */
export const OpenFails: Story = { args: { hit: INSTANT, onOpen: async () => false } }

export const NoPriceNoArt: Story = { args: { hit: testHit({ price: null }) } }
