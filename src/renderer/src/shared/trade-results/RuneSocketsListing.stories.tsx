import type { Meta, StoryObj } from '@storybook/react'
import { TradeListings } from './TradeListings'
import type { Listing } from '../trade-types'
import { initItemClassMaps } from '../constants'

// Socket layout needs the class -> slot size map the overlay fills on launch.
initItemClassMaps(2)

const ICON =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQXJtb3Vycy9HbG92ZXMvQmFzZXR5cGVzL0dsb3Zlc0RleEludDAxIiwidyI6MiwiaCI6Miwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/5595d33f3d/GlovesDexInt01.png'

const IRON_RUNE = {
  name: 'Perfect Iron Rune',
  icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvUnVuZXMvUGVyZmVjdFJ1bmVFbmhhbmNlIiwidyI6MSwiaCI6MSwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/21cf0ab567/PerfectRuneEnhance.png',
  socketedIcon:
    'https://web.poecdn.com/gen/image/WzIxLDE0LHsiayI6IjJEQXJ0L1VJSW1hZ2VzL0luR2FtZS9FbmRnYW1lUnVuZVNvY2tldEZpbGxlZCIsInJlYWxtIjoicG9lMiJ9XQ/bf6782a224/EndgameRuneSocketFilled.png',
  mods: [
    'Martial Weapon: 20% increased Physical Damage',
    'Wand or Staff: 35% increased Spell Damage',
    'Armour: 20% increased Armour, Evasion and Energy Shield',
  ],
  bondedMods: [
    'Bonded:',
    'Martial Weapon: 20% increased effect of Fully Broken Armour',
    'Armour:',
    '+20 to maximum Life',
    '+20 to maximum Mana',
  ],
}

const KATLAS_GLOOM = {
  name: "Katla's Gloom",
  icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvRXhwZWRpdGlvbjIvR2FtZVdhcnBSdW5lQ2hhb3MiLCJ3IjoxLCJoIjoxLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/aa105273f6/GameWarpRuneChaos.png',
  socketedIcon:
    'https://web.poecdn.com/gen/image/WzIxLDE0LHsiayI6IjJEQXJ0L1VJSW1hZ2VzL0luR2FtZS9SdW5lU29ja2V0RmlsbGVkQ2hhb3MiLCJyZWFsbSI6InBvZTIifV0/edc004b65c/RuneSocketFilledChaos.png',
  mods: ['Gloves: Can roll Decay modifiers'],
  bondedMods: ['Bonded:', 'Gloves: 25% reduced Effect of Non-Damaging Ailments on you'],
}

function listing(id: string, baseType: string, sockets: NonNullable<Listing['itemData']>['sockets']): Listing {
  return {
    id,
    price: { amount: 5, currency: 'exalted' },
    account: 'Vesper_Seller',
    online: true,
    instantBuyout: true,
    icon: ICON,
    itemData: { baseType, rarity: 'Rare', ilvl: 81, sockets },
  }
}

const meta: Meta<typeof TradeListings> = {
  title: 'TradeResults/RuneSockets',
  component: TradeListings,
  globals: { poeVersion: 2 },
  args: {
    total: 1,
    itemRarity: 'Rare',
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

/** Both sockets filled; hover either rune for its armour effect. */
export const BodyArmour: StoryObj<typeof TradeListings> = {
  args: {
    listings: [
      listing('story-body', 'Vile Robe', [
        { group: 0, sColour: '', rune: IRON_RUNE },
        { group: 1, sColour: '', rune: IRON_RUNE },
      ]),
    ],
    expandedListing: 'story-body',
    itemClass: 'Body Armours',
    itemName: 'Vile Robe',
  },
}

/** One rune beside an empty socket. */
export const Gloves: StoryObj<typeof TradeListings> = {
  args: {
    listings: [
      listing('story-gloves', 'Stocky Mitts', [
        { group: 0, sColour: '', rune: KATLAS_GLOOM },
        { group: 1, sColour: '' },
      ]),
    ],
    expandedListing: 'story-gloves',
    itemClass: 'Gloves',
    itemName: 'Stocky Mitts',
  },
}
