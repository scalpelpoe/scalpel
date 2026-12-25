import type { Meta, StoryObj } from '@storybook/react-vite'
import type { RuntimeSettings } from '@shared/types'
import { PoeVersionProvider } from '../../shared/poe-version-context'
import { ExtraFeaturesPanel } from './ExtraFeaturesPanel'

function Board({ version }: { version: 1 | 2 }): JSX.Element {
  const settings = {
    poeVersion: version,
    hiddenTabs: [],
    appMacros: [{ action: 'toggleWhiteboard', hotkey: 'Ctrl+Shift+W' }],
    chatCommands: [],
    activeProfile: { cheatSheets: { globalHotkey: '', categories: [] } },
  } as unknown as RuntimeSettings
  return (
    <PoeVersionProvider version={version}>
      <div className="bg-bg-solid" style={{ width: 540, padding: 14 }}>
        <ExtraFeaturesPanel
          settings={settings}
          onSettingsChange={() => undefined}
          update={() => undefined}
          tryHotkey={() => true}
          onOpenSettingsTab={() => undefined}
          onHideTab={() => undefined}
        />
      </div>
    </PoeVersionProvider>
  )
}

const meta: Meta<typeof Board> = {
  title: 'Overlay / Extra Features',
  component: Board,
}
export default meta

type Story = StoryObj<typeof Board>

export const PoE2: Story = { args: { version: 2 } }

/** Scalpel Stream is PoE2-only, so its half has no settings link. */
export const PoE1: Story = { args: { version: 1 } }
