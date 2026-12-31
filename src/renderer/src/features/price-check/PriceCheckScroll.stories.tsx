import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  entryAtScope,
  type ItemOverrides,
  type OverrideScope,
  type OverrideScopeKind,
  type OverrideTarget,
} from '@shared/price-check-overrides'
import type { PoeItem } from '@shared/types'
import { PriceCheck } from './PriceCheck'
import type { Listing, StatFilter } from './types'

const ITEM = {
  itemClass: 'Body Armours',
  rarity: 'Rare',
  name: 'Fate Curtain',
  baseType: 'Twilight Regalia',
  itemLevel: 87,
  quality: 27,
  sockets: 'W-W-W-B-B-B',
  linkedSockets: 6,
  energyShield: 1334,
  identified: true,
  influence: [],
  explicits: ['+55 to Intelligence'],
  implicits: ['+25% to Critical Strike Multiplier for Spell Damage'],
  enchants: [],
  imbues: [],
} as unknown as PoeItem

let nextId = 0
const row = (type: string, text: string, value: number, enabled: boolean): StatFilter => ({
  id: `${type}.story_${nextId++}`,
  text,
  value,
  min: Math.floor(value * 0.9),
  max: null,
  enabled,
  type,
})
const chip = (id: string, text: string, enabled: boolean, chipState?: 'min'): StatFilter => ({
  id,
  text,
  value: 87,
  min: chipState ? 87 : null,
  max: null,
  enabled,
  type: id.startsWith('socket') ? 'socket' : 'misc',
  ...(chipState ? { chipState } : {}),
})

const CHIPS = [
  chip('socket.links', '6L', true),
  chip('socket.white', '3 White Sockets', false),
  chip('misc.basetype', 'Twilight Regalia', true),
  chip('misc.quality', 'Quality: 27%', false),
]
const STATS = [
  row('defence', 'Energy Shield: 1334', 1334, true),
  row('pseudo', 'Total Elemental Resistance', 21, true),
  row('pseudo', '+# total to Intelligence', 55, false),
  row('implicit', '+25% to Critical Strike Multiplier for Spell Damage', 25, true),
  row('explicit', '+55 to Intelligence', 55, true),
  row('explicit', '+102 to maximum Energy Shield', 102, true),
  row('explicit', '43% increased Energy Shield', 43, false),
  row('explicit', '17% increased Stun and Block Recovery', 17, false),
]
const EVERY_SECTION = [
  ...STATS,
  ...['weapon', 'enchant', 'rune', 'skill', 'temple', 'map'].map((type) => row(type, `A ${type} filter`, 12, true)),
]

const listings = (count: number): Listing[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `listing-${i}`,
    price: { amount: 50 + i, currency: 'divine' },
    account: `Seller#${1000 + i}`,
    online: i % 3 !== 0,
    instantBuyout: i % 2 === 0,
    indexed: new Date(Date.now() - i * 3_600_000).toISOString(),
  }))

const SCOPES: OverrideScope[] = [
  { kind: 'base', value: 'Twilight Regalia' },
  { kind: 'class', value: 'Body Armours' },
  { kind: 'all', value: '' },
]

/** Keeps overrides in memory, so right-clicking a filter works in the story. */
function overridesApi(): object {
  let current: ItemOverrides = { scopes: SCOPES, entries: [] }
  const change = (kind: OverrideScopeKind, target: OverrideTarget, enabled?: boolean): ItemOverrides => {
    const scope = SCOPES.find((s) => s.kind === kind)!
    const old = entryAtScope(current.entries, scope, target)
    const entries = current.entries.filter((e) => e !== old)
    if (enabled !== undefined) entries.push({ ...target, scope: scope.kind, value: scope.value, enabled })
    current = { scopes: SCOPES, entries }
    return current
  }
  return {
    getPriceCheckOverrides: async () => current,
    setPriceCheckOverride: async (_: number, kind: OverrideScopeKind, target: OverrideTarget, enabled: boolean) =>
      change(kind, target, enabled),
    clearPriceCheckOverride: async (_: number, kind: OverrideScopeKind, target: OverrideTarget) => change(kind, target),
  }
}

/** PriceCheck reads its search from the preload, so each story answers with its own results. */
function stubApi(count: number): void {
  const off = (): void => undefined
  Object.assign(window.api, {
    onRateLimit: () => off,
    onTradePenalty: () => off,
    checkBulkItem: async () => false,
    exchangeDetails: async () => null,
    uniqueTracker: async () => null,
    ...overridesApi(),
    recordPrefObservation: off,
    tradeSearch: async () => ({
      total: count,
      listings: listings(count),
      queryId: `story-${Math.random()}`,
      remainingIds: [],
    }),
  })
}

interface Args {
  filters: StatFilter[]
  results: number
  labels: boolean
  /** The overlay adds this class when the panel is too short for a separate list. */
  short: boolean
  height: number
}

function Panel({ filters, results, labels, short, height }: Args): JSX.Element {
  stubApi(results)
  return (
    <div
      className={`readable-ui flex flex-col ${short ? 'compact-price' : ''}`}
      style={{ width: 440, maxHeight: height }}
    >
      <PriceCheck
        item={ITEM}
        statFilters={filters}
        showSearchLabels={labels}
        league="Standard"
        poeVersion={1}
        chaosPerDivine={220}
        sessionId={1}
        learnedDecisions={{}}
        onClose={() => {}}
      />
    </div>
  )
}

const meta: Meta<Args> = {
  title: 'Price Check / Collapsing filters',
  render: (args) => <Panel {...args} />,
  args: { filters: [...CHIPS, ...STATS], results: 40, labels: true, short: false, height: 760 },
}
export default meta

export const Default: StoryObj<Args> = {}
export const FirstSectionUnused: StoryObj<Args> = {
  args: {
    filters: [{ ...STATS[0], enabled: false }, ...STATS.slice(1)],
  },
}
export const MoreSectionsThanRoom: StoryObj<Args> = { args: { filters: [...CHIPS, ...EVERY_SECTION] } }
export const LabelsOff: StoryObj<Args> = { args: { labels: false } }
export const FewListings: StoryObj<Args> = { args: { results: 2 } }
export const OnlyItemFilters: StoryObj<Args> = { args: { filters: CHIPS } }
export const ShortPanel: StoryObj<Args> = { args: { short: true, height: 420 } }
