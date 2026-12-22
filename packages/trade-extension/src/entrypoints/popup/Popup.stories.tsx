import type { Meta, StoryObj } from '@storybook/react-vite'
import logo from '../../../public/icon/32.png?url'
import { setAssetResolver } from '../../asset-url'
import { App } from './App'

setAssetResolver(() => logo)

const meta: Meta<typeof App> = {
  title: 'Trade Extension/Popup',
  component: App,
  // The popup's own sheet (popup.css) is not loaded here; Storybook's global styles carry the same tokens.
  decorators: [
    (Story) => (
      <div style={{ background: 'var(--bg-solid)', width: 260 }}>
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof App>

export const Connected: Story = { args: { version: '0.1.0', checkLink: async () => true } }
export const NotConnected: Story = { args: { version: '0.1.0', checkLink: async () => false } }
/** Before the background has answered. */
export const Checking: Story = { args: { version: '0.1.0', checkLink: () => new Promise(() => {}) } }
