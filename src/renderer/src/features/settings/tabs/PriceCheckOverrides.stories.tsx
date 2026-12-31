import type { Meta, StoryObj } from '@storybook/react-vite'
import { useRef } from 'react'
import { type OverrideListEntry, sameOverride } from '@shared/price-check-overrides'
import { PriceCheckOverrides } from './PriceCheckOverrides'

const SAVED: OverrideListEntry[] = [
  { id: 'explicit.life', scope: 'class', value: 'Rings', enabled: true, name: '+# to maximum Life' },
  { id: 'misc.corrupted', scope: 'all', value: '', enabled: false, name: 'Corrupted' },
  { id: 'explicit.dex', scope: 'unique', value: 'Headhunter', enabled: true, name: '+# to Dexterity' },
  {
    id: 'explicit.long',
    scope: 'class',
    value: 'One Hand Swords',
    enabled: true,
    name: '#% increased Elemental Damage with Attack Skills during any Flask Effect (crafted)',
  },
]

const MODS = [
  '+# to maximum Life',
  '+#% to Fire Resistance',
  '+#% to Chaos Resistance',
  '#% increased Movement Speed',
  'Adds # to # Physical Damage to Attacks',
  'Quality',
]
const ITEMS: Array<Pick<OverrideListEntry, 'scope' | 'value'>> = [
  { scope: 'all', value: '' },
  { scope: 'class', value: 'Rings' },
  { scope: 'class', value: 'Boots' },
  { scope: 'class', value: 'One Hand Swords' },
  { scope: 'base', value: 'Two-Toned Boots' },
  { scope: 'unique', value: 'Headhunter' },
  { scope: 'unique', value: 'Mageblood' },
]
const MANY: OverrideListEntry[] = ITEMS.flatMap((item, i) =>
  MODS.map((name, j) => ({
    ...item,
    id: name,
    name,
    enabled: (i + j) % 3 !== 0,
    // Learning only ever covers an item type or a unique.
    ...(j === 2 && (item.scope === 'class' || item.scope === 'unique') ? { learned: true as const } : {}),
  })),
)

/** Answers the section's IPC calls from memory, so every control works in the story. */
function installApi(initial: OverrideListEntry[]): void {
  let current = initial
  const win = window as unknown as { api?: Record<string, unknown> }
  win.api = win.api ?? {}
  Object.assign(win.api, {
    listPriceCheckOverrides: async () => current,
    updatePriceCheckOverride: async (entry: OverrideListEntry) => {
      current = current.map((e) => (sameOverride(e, entry) ? { ...e, enabled: entry.enabled, learned: undefined } : e))
      return current
    },
    removePriceCheckOverrides: async (gone: OverrideListEntry[]) => {
      current = current.filter((e) => !gone.some((g) => sameOverride(e, g)))
      return current
    },
  })
}

function Board({ saved }: { saved: OverrideListEntry[] }): JSX.Element {
  const installed = useRef(false)
  if (!installed.current) {
    installApi(saved)
    installed.current = true
  }
  return (
    <div style={{ width: 320, padding: 12 }}>
      <PriceCheckOverrides poeVersion={1} />
    </div>
  )
}

const meta: Meta<typeof Board> = {
  title: 'Settings / Price check overrides',
  component: Board,
}
export default meta

type Story = StoryObj<typeof Board>

export const Saved: Story = { args: { saved: SAVED } }

/** A player who has set a lot: groups, search, filters and sorting. */
export const Many: Story = { args: { saved: MANY } }

export const Empty: Story = { args: { saved: [] } }
