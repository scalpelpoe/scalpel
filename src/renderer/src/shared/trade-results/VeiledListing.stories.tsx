import type { Meta, StoryObj } from '@storybook/react'
import { ExpandedListing } from './ExpandedListing'
import type { Listing } from '../trade-types'

// A veiled Paradoxica as /api/trade/fetch returns it on 3.30: its two veiled mods
// come back in `veiledMods`, mapped to one slot each (#693).
const listing: Listing = {
  id: 'story-veiled',
  price: { amount: 20, currency: 'chaos' },
  account: 'Vesper_Seller',
  online: true,
  instantBuyout: true,
  itemData: {
    name: 'Paradoxica',
    baseType: 'Vaal Rapier',
    rarity: 'Unique',
    ilvl: 84,
    implicitMods: ['+25% to Global Critical Strike Multiplier'],
    explicitMods: [
      'Attacks with this Weapon deal Double Damage',
      '18% increased Attack Speed',
      '+300 to Accuracy Rating',
    ],
    veiledSlots: ['prefix', 'suffix'],
  },
}

const meta: Meta<typeof ExpandedListing> = {
  title: 'TradeResults/Veiled',
  component: ExpandedListing,
  args: { listing, itemClass: 'Thrusting One Hand Swords', itemName: 'Paradoxica', itemRarity: 'Unique' },
}
export default meta

/** Each unrevealed veiled mod is a grey "Veiled Mod" line after the explicits. */
export const Expanded: StoryObj<typeof ExpandedListing> = {}
