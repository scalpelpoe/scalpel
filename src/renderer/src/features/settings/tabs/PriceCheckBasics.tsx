import type { AppSettings } from '@shared/types'
import { HotkeyField } from '@renderer/components/primitives/HotkeyField'
import { m } from '@shared/paraglide/messages.js'
import { PoeLoginButton } from './PoeLoginButton'

interface Props {
  settings: Pick<AppSettings, 'priceCheckHotkey'>
  update: (key: 'priceCheckHotkey', value: string) => void
  tryHotkey: (hotkey: string, slot: { kind: 'pricecheck' }) => boolean
}

/** What price checking needs before its first use: the hotkey and the trade login.
 *  Shown on top of the settings tab, and on its own during onboarding. */
export function PriceCheckBasics({ settings, update, tryHotkey }: Props): JSX.Element {
  return (
    // The two rows sit tighter than the tab's outer section gap, matching Defaults.
    <div className="flex flex-col gap-[10px]">
      <section>
        <label>{m.settings_pc_hotkey()}</label>
        <div className="mt-[2px]">
          <HotkeyField
            value={settings.priceCheckHotkey}
            onChange={(acc) => {
              if (!tryHotkey(acc, { kind: 'pricecheck' })) return
              update('priceCheckHotkey', acc)
            }}
          />
        </div>
      </section>

      <section>
        <label>{m.settings_pc_trade_login()}</label>
        <div className="mt-[2px]">
          <PoeLoginButton />
        </div>
      </section>
    </div>
  )
}
