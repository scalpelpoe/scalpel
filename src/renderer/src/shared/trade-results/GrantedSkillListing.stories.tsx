import type { Meta, StoryObj } from '@storybook/react'
import { TradeListings } from './TradeListings'
import type { Listing } from '../trade-types'
import { initItemClassMaps } from '../constants'

// Socket layout needs the class -> slot size map the overlay fills on launch.
initItemClassMaps(2)

const SKILL_ICON =
  'https://web.poecdn.com/gen/image/WzIxLDE0LHsiayI6IjJEQXJ0L1NraWxsSWNvbnMvR2xvb21Gb3JtIiwicmVhbG0iOiJwb2UyIn1d/320427a38f/GloomForm.png'

function listing(id: string, itemData: Listing['itemData']): Listing {
  return {
    id,
    price: { amount: 60, currency: 'divine' },
    account: 'Vesper_Seller',
    online: true,
    instantBuyout: true,
    icon: SKILL_ICON,
    itemData: { rarity: 'Unique', ilvl: 75, ...itemData },
  }
}

const meta: Meta<typeof TradeListings> = {
  title: 'TradeResults/GrantedSkills',
  component: TradeListings,
  globals: { poeVersion: 2 },
  args: {
    total: 1,
    itemRarity: 'Unique',
    setExpandedListing: () => {},
    priceChipMinWidth: 64,
    queryId: 'storybook',
    league: 'Standard',
  },
  decorators: [
    (Story) => (
      <div className="w-[540px] h-[320px] flex flex-col px-[14px] text-text">
        <Story />
      </div>
    ),
  ],
}
export default meta

/** The skill's support sockets sit at the end of its line. */
export const OneSkill: StoryObj<typeof TradeListings> = {
  args: {
    listings: [
      listing('story-gloomform', {
        name: 'Gloomform',
        baseType: 'Waxed Jacket',
        grantedSkills: [{ text: 'Level 20 Shadow Illusion', icon: SKILL_ICON, sockets: 4 }],
        explicitMods: ['164% increased Evasion and Energy Shield', '20% reduced Light Radius'],
      }),
    ],
    expandedListing: 'story-gloomform',
    itemClass: 'Body Armours',
    itemName: 'Gloomform',
  },
}

/** A long line at the maximum of five sockets, and a skill that takes no supports. */
export const TwoSkills: StoryObj<typeof TradeListings> = {
  args: {
    listings: [
      listing('story-lich', {
        name: 'The Unborn Lich',
        baseType: 'Ashen Staff',
        grantedSkills: [
          { text: 'Level 20 His Scattering Calamity', icon: SKILL_ICON, sockets: 5 },
          { text: 'Spear Throw', icon: SKILL_ICON },
        ],
      }),
    ],
    expandedListing: 'story-lich',
    itemClass: 'Staves',
    itemName: 'The Unborn Lich',
  },
}
