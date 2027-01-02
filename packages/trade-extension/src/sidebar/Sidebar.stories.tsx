import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  folder,
  historyEntry,
  liveFind,
  makeStoryEnv,
  pinnedItem,
  sellerListing,
  SidebarFrame,
  STORY_NOW,
  STORY_RATES,
  type StoryEnvOptions,
  trade,
} from './story-env'

const meta: Meta = {
  title: 'Trade Extension/Sidebar',
  parameters: { layout: 'fullscreen' },
}
export default meta

type Story = StoryObj

const ago = (mins: number) => new Date(STORY_NOW - mins * 60_000).toISOString()

function seed(): Pick<StoryEnvOptions, 'folders' | 'trades'> {
  const rings = folder('Ring bases', 'chaos')
  const boots = folder('Boots for the Slayer', 'slayer')
  const maps = folder('T17 maps', 'map')
  const empty = folder('Next league', null)
  const old = folder('Settlers leftovers', 'divine', { archivedAt: ago(60 * 24 * 40) })
  const older = folder('Necropolis crafts', 'essence', { archivedAt: ago(60 * 24 * 120) })
  return {
    folders: [rings, boots, maps, empty, old, older],
    trades: [
      trade(rings, 'Ring (Rare) +# to maximum Life, two resists'),
      trade(rings, 'Opal Ring, 80+ life', { completedAt: ago(30) }),
      trade(rings, 'Vermillion Ring for crafting bases with a really long name that truncates'),
      trade(boots, 'Two-Toned Boots (Rare) 30% MS'),
      trade(boots, 'Boots (Unique) Seven-League Step', { type: 'exchange' }),
      trade(maps, 'Originator 16.5 maps, 100+ quant'),
      trade(old, 'Mageblood'),
      trade(older, 'Deafening Essence of Greed'),
    ],
  }
}

export const Folders: Story = {
  render: () => {
    const data = seed()
    return (
      <SidebarFrame
        env={makeStoryEnv({ ...data, query: {} })}
        bookmarks={{ initialExpanded: [data.folders?.[0].id ?? '', data.folders?.[1].id ?? ''] }}
      />
    )
  },
}

/** One level of subfolders, and the panel at its narrowest. */
const subfolders = (width?: number): Story => ({
  render: () => {
    const bow = folder('Lightning Arrow', 'deadeye')
    const flips = folder('Flipping', 'divine')
    const sub = (title: string) => folder(title, null, { parentId: bow.id })
    const [rings, boots, jewels, amulets] = ['Rings', 'Boots', 'Cluster jewels', 'Amulets'].map(sub)
    const env = makeStoryEnv({
      query: {},
      folders: [bow, flips, rings, boots, jewels, amulets],
      trades: [
        trade(rings, 'Ring (Rare): Life, Fire Res'),
        trade(rings, 'Opal Ring (Rare): Life, Chaos Res', { completedAt: ago(30) }),
        trade(rings, 'Vermillion Ring for crafting bases with a long name'),
        trade(boots, 'Two-Toned Boots (Rare): Movement Speed'),
        trade(jewels, 'Large Cluster Jewel: Projectile Damage'),
        trade(bow, 'Mageblood'),
        trade(bow, 'Headhunter'),
        trade(flips, 'Awakener Orb'),
      ],
    })
    if (width) env.layout.getState().set({ width })
    return <SidebarFrame env={env} bookmarks={{ initialExpanded: [bow.id, rings.id, amulets.id] }} />
  },
})
export const Subfolders: Story = subfolders()
export const SubfoldersNarrow: Story = subfolders(280)

export const PoE2Folders: Story = {
  render: () => {
    const caster = folder('Spirit Walker gear', 'poe2-spirit-walker', { game: 'poe2' })
    const ms = folder('Martial Artist', 'poe2-martial-artist', { game: 'poe2' })
    const dv = folder('Disciple of Varashta', 'poe2-disciple-of-varashta', { game: 'poe2' })
    const ex = folder('Exalt flips', 'poe2-exalt', { game: 'poe2' })
    return (
      <SidebarFrame
        env={makeStoryEnv({
          url: 'https://pathofexile2.com/trade/search/poe2/Dawn/H4sIAAAAAAAAA',
          folders: [caster, ms, dv, ex],
          trades: [trade(ex, 'Waystone T15 (Rare)', { game: 'poe2' })],
        })}
        bookmarks={{ initialExpanded: [ex.id] }}
      />
    )
  },
}

export const ArchiveView: Story = {
  render: () => <SidebarFrame env={makeStoryEnv(seed())} bookmarks={{ initialArchived: true }} />,
}

export const Empty: Story = {
  render: () => <SidebarFrame env={makeStoryEnv()} />,
}

export const NoCurrentSearch: Story = {
  render: () => {
    const data = seed()
    return (
      <SidebarFrame
        env={makeStoryEnv({ ...data, url: 'https://www.pathofexile.com/trade/search/Standard' })}
        bookmarks={{ initialExpanded: [data.folders?.[0].id ?? ''] }}
      />
    )
  },
}

export const ImportResult: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv(seed())}
      bookmarks={{ initialDialog: { kind: 'import', result: { imported: 7, skipped: 1, skippedTrades: 3 } } }}
    />
  ),
}

const LIVE_URL = 'https://www.pathofexile.com/trade/search/Standard/Ab1cD/live'

export const LiveSearch: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ ...seed(), url: LIVE_URL })} />,
}

export const LiveSearchNotConnected: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ ...seed(), url: LIVE_URL, linked: false })} />,
}

export const FolderEditor: Story = {
  render: () => <SidebarFrame env={makeStoryEnv(seed())} bookmarks={{ initialDialog: { kind: 'new-folder' } }} />,
}

export const History: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({
        page: 'history',
        history: [
          historyEntry('Ring (Rare)', 0, ['maximum Life', 'Fire Resistance']),
          historyEntry('Ring (Rare)', 4, [
            'Cast Speed',
            'Chaos Resistance',
            'Mana Regeneration Rate',
            'all Attributes',
          ]),
          historyEntry('Any item', 9, ['Item Rarity']),
          historyEntry('Mageblood Heavy Belt', 12),
          historyEntry('Two-Toned Boots (Rare)', 95),
          historyEntry('Untitled search', 60 * 26),
          historyEntry('Divine Orb', 60 * 24 * 5),
        ],
      })}
    />
  ),
}

/** Years of searches, in more than one league. */
export const HistoryLong: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({
        page: 'history',
        history: Array.from({ length: 5000 }, (_, i) =>
          historyEntry(
            ['Ring (Rare)', 'Mageblood Heavy Belt', 'Two-Toned Boots (Rare)', 'Any item'][i % 4],
            i * 200,
            i % 4 === 1 ? undefined : ['maximum Life', ['Fire Resistance', 'Movement Speed', 'Cast Speed'][i % 3]],
            i % 5 === 0 ? 'https://www.pathofexile.com/trade/search/Covens/Ab1cD' : undefined,
          ),
        ),
      })}
    />
  ),
}

export const HistoryEmpty: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'history' })} />,
}

export const ReadOnly: Story = {
  render: () => {
    const data = seed()
    return (
      <SidebarFrame
        env={makeStoryEnv({ ...data, readOnly: true })}
        bookmarks={{ initialExpanded: [data.folders?.[0].id ?? ''] }}
      />
    )
  },
}

export const SaveError: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({
        ...seed(),
        saveError: 'QUOTA_BYTES quota exceeded',
        failures: { equivalentPricing: 'rates unavailable' },
      })}
    />
  ),
}

export const Loading: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ loading: true })} />,
}

export const Collapsed: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ ...seed(), collapsed: true })} />,
}

export const DockedLeft: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ ...seed(), side: 'left' })} />,
}

export const FromScalpel: Story = {
  render: () => {
    const data = seed()
    return (
      <SidebarFrame
        env={makeStoryEnv({
          ...data,
          handoff: {
            game: 'poe1',
            slug: 'Ab12cD',
            name: 'Doom Loop',
            baseType: 'Ruby Ring',
            rarity: 'Rare',
            filters: [
              { text: '+92 to maximum Life', min: 80, max: null, learned: false },
              { text: '+41% to Fire Resistance', min: 35, max: 45, learned: true },
              { text: '+38% to Cold Resistance', min: 30, max: null, learned: false },
              { text: '12% increased Movement Speed', min: null, max: 15, learned: true },
            ],
          },
        })}
      />
    )
  },
}

export const LiveEmpty: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'live' })} />,
}

export const LiveSeveral: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({
        page: 'live',
        finds: [
          liveFind('Doom Band', 'Diamond Ring'),
          liveFind('', 'Astral Plate', { matched: [], price: null }, 3),
          liveFind('Chimeric Spiral With A Very Long Name That Truncates', 'Vaal Regalia', { corrupted: true }, 75),
        ],
      })}
    />
  ),
}

export const PinnedEmpty: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'pinned' })} />,
}

export const PinnedSeveral: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({
        page: 'pinned',
        pins: [
          pinnedItem('Doom Band', 'Diamond Ring', {}, 4000),
          pinnedItem('', 'Astral Plate', { searchSlug: null }, 90),
          pinnedItem('Chimeric Spiral With A Very Long Name That Truncates', 'Vaal Regalia', {}, 5),
        ],
      })}
    />
  ),
}

/** The Game theme on a PoE2 page. */
export const PinnedPoe2: Story = {
  render: () => {
    const corrupted = pinnedItem('Doom Band', 'Breach Ring', { game: 'poe2' }, 40)
    corrupted.listing.icon = new URL('../assets/folder-icons/chaos.png', import.meta.url).href
    corrupted.listing.item.corrupted = true
    corrupted.listing.item.mods.push({
      text: '20% increased effect of Prefixes',
      kind: 'enchant',
      statIds: [],
      affixName: null,
      tier: null,
    })
    return (
      <SidebarFrame
        env={makeStoryEnv({
          page: 'pinned',
          theme: 'game',
          url: 'https://pathofexile2.com/trade/search/poe2/Standard',
          pins: [pinnedItem('', 'Astral Plate', { game: 'poe2', searchSlug: null }, 90), corrupted],
        })}
      />
    )
  },
}

export const PinnedReadOnly: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({ page: 'pinned', readOnly: true, pins: [pinnedItem('Doom Band', 'Diamond Ring')] })}
    />
  ),
}

export const Settings: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ ...seed(), page: 'settings' })} />,
}

export const SettingsDockedLeft: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'settings', side: 'left' })} />,
}

export const About: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'about' })} />,
}

const themed = (theme: StoryEnvOptions['theme'], url?: string): Story => ({
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'settings', theme, url })} />,
})
export const ThemeCharcoal: Story = themed('charcoal')
export const ThemeGamePoe1: Story = themed('game')
export const ThemeGamePoe2: Story = themed('game', 'https://pathofexile2.com/trade/search/poe2/Standard')
export const ThemeNavy: Story = themed('navy')
export const ThemeMono: Story = themed('mono')

const chaos = (amount: number) => ({ amount, currency: 'chaos' })
const divine = (amount: number) => ({ amount, currency: 'divine' })

const SELLER_LISTINGS = [
  sellerListing('RingTrader#4821', 'Doom Band', 'Diamond Ring', chaos(40)),
  sellerListing('MapHoarder#0007', '', 'Crimson Temple Map', chaos(12)),
  sellerListing('RingTrader#4821', 'Dusk Loop', 'Two-Stone Ring', chaos(75)),
  sellerListing('AVeryLongAccountNameThatDoesNotFit#1234', 'Armageddon Knuckle', 'Vermillion Ring', chaos(80)),
  sellerListing('RingTrader#4821', 'Gale Turn', 'Opal Ring', divine(1.5)),
  ...Array.from({ length: 7 }, (_, i) =>
    sellerListing('MapHoarder#0007', '', i % 2 ? 'Jungle Valley Map' : 'Crimson Temple Map', chaos(13 + i), 'Normal'),
  ),
  sellerListing('AVeryLongAccountNameThatDoesNotFit#1234', 'Le Heup of All', 'Iron Ring', null, 'Unique'),
  sellerListing('OnlyOne#1111', 'Sorrow Coil', 'Ruby Ring', chaos(90)),
]

export const Sellers: Story = {
  render: () => (
    <SidebarFrame
      height={900}
      env={makeStoryEnv({ page: 'sellers', query: {}, listings: SELLER_LISTINGS, rates: STORY_RATES })}
    />
  ),
}

/** The ring around the Sellers icon, until the page is open. */
export const SellersCue: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'history', query: {}, listings: SELLER_LISTINGS })} />,
}

/** Without rates, a total in two currencies shows both. */
export const SellersNoRates: Story = {
  render: () => (
    <SidebarFrame height={900} env={makeStoryEnv({ page: 'sellers', query: {}, listings: SELLER_LISTINGS })} />
  ),
}

export const SellersCollapsedListings: Story = {
  render: () => (
    <SidebarFrame
      env={makeStoryEnv({
        page: 'sellers',
        query: { filters: { trade_filters: { filters: { collapse: { option: 'true' } } } } },
        listings: [SELLER_LISTINGS[0], SELLER_LISTINGS[1]],
      })}
    />
  ),
}

export const SellersNone: Story = {
  render: () => (
    <SidebarFrame env={makeStoryEnv({ page: 'sellers', query: {}, listings: SELLER_LISTINGS.slice(0, 2) })} />
  ),
}

export const SellersEmpty: Story = {
  render: () => <SidebarFrame env={makeStoryEnv({ page: 'sellers' })} />,
}
