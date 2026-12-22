import type { Meta, StoryObj } from '@storybook/react-vite'
import itemArt from '@scalpel/item-data/poe1.json'
import type { LiveHitsState } from '@shared/contracts/trade-link'
import { getGameFeatures } from '@shared/game-features'
import { TitleBar } from '../../overlay/TitleBar'
import { LiveHitsPanel } from './LiveHitsPanel'
import { testHit } from './test-hit'

/** The overlay's Live search hits view: the last 20 results of the live searches in the browser.
 *  Each story shows the title bar above, so the button can be checked too.
 *  The buttons on the cards are safe to click: the preview stubs the calls. */
const meta: Meta<typeof LiveHitsPanel> = {
  title: 'Overlay / Live Search Hits',
  component: LiveHitsPanel,
  decorators: [frame],
}
export default meta

type Story = StoryObj<typeof LiveHitsPanel>

const art = (name: string): string | null => (itemArt as Record<string, string>)[name] ?? null

const RING = testHit({
  id: 'ring',
  art: art('Two-Stone Ring'),
  matched: [
    { text: '+16% to Fire and Cold Resistances', kind: 'implicit' },
    { text: '+92 to maximum Life', kind: 'explicit' },
  ],
})
const BELT = testHit({
  id: 'belt',
  name: 'Headhunter',
  baseType: 'Leather Belt',
  rarity: 'Unique',
  art: art('Headhunter'),
  instant: false,
  price: { amount: 45, currency: 'divine' },
})
const NO_PRICE = testHit({ id: 'plain', price: null })

const FEW: LiveHitsState = { hits: [RING, BELT, NO_PRICE], unseen: 0 }

/** The 540px overlay panel: title bar, then the view in a full-height content area. */
function frame(Story: () => JSX.Element, { args }: { args: { state?: LiveHitsState } }): JSX.Element {
  return (
    <div className="w-[540px] max-h-[600px] bg-bg border border-border rounded-[10px] overflow-hidden flex flex-col">
      <TitleBar
        view="livehits"
        overlayData={null}
        poeVersion={1}
        features={getGameFeatures(1)}
        hasPriceCheckData={false}
        hiddenTabs={new Set()}
        hiddenPluginTabIds={new Set()}
        pluginTabs={[]}
        showLiveHits
        unseenLiveHits={args.state?.unseen ?? 0}
        onSetView={() => {}}
        onClose={() => {}}
        onMouseDown={() => {}}
      />
      <div className="flex flex-col flex-1 overflow-hidden relative">
        <Story />
      </div>
    </div>
  )
}

export const Hits: Story = { args: { state: FEW } }

/** The most it holds. The list scrolls. */
export const Full: Story = {
  args: {
    state: {
      hits: Array.from({ length: 20 }, (_, i) => ({ ...FEW.hits[i % 3], key: `poe1:${i}` })),
      unseen: 0,
    },
  },
}

export const LoggedOut: Story = {
  args: { state: { hits: FEW.hits.map((hit) => ({ ...hit, loggedIn: false })), unseen: 0 } },
}

/** Nothing yet. */
export const Empty: Story = { args: { state: { hits: [], unseen: 0 } } }

/** The notifications, or the link to the browser extension, are off. */
export const Off: Story = { args: { state: { hits: [], unseen: 0 }, notify: false } }

/** A new hit waits while the pointer holds the list, so the button of the open view has its dot. */
export const Unseen: Story = { args: { state: { ...FEW, unseen: 1 } } }
