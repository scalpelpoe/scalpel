import type { AppSettings } from '@shared/types'
import { prettyHotkey } from '../../components/primitives/hotkey-utils'
import { StepFooter } from '../StepFooter'
import { StepHeader } from '../StepHeader'
import { m } from '@shared/paraglide/messages.js'

export function DoneStep({
  settings,
  onOpenSettings,
  onCloseWindow,
}: {
  settings: Pick<AppSettings, 'hotkey' | 'priceCheckHotkey'>
  onOpenSettings: () => void
  onCloseWindow: () => void
}): JSX.Element {
  return (
    <div>
      <StepHeader title={m.onb_done_title()} subtitle={m.onb_done_subtitle()} />
      {/* Whoever skipped the setup hasn't seen either key yet. */}
      <dl className="m-0 flex flex-col gap-2 text-[13px]">
        {[
          { label: m.settings_filter_hotkey(), hotkey: settings.hotkey },
          { label: m.settings_pc_hotkey(), hotkey: settings.priceCheckHotkey },
        ].map(({ label, hotkey }) => (
          <div key={label} className="flex items-center justify-between gap-4">
            <dt className="text-text-dim">{label}</dt>
            <dd className="m-0 font-semibold text-text">{prettyHotkey(hotkey) || m.hotkey_unset()}</dd>
          </div>
        ))}
      </dl>
      {/* Uses StepFooter directly rather than NavButtons: these are two terminal
          actions, not a Back/Next pair, but they sit where every other step's
          buttons sit. */}
      <StepFooter>
        <div className="flex gap-[10px]">
          <button className="primary px-6 py-[10px] text-[13px] font-semibold" onClick={onOpenSettings}>
            {m.onb_done_open_settings()}
          </button>
          <button onClick={onCloseWindow} className="px-6 py-[10px] text-[13px]">
            {m.onb_done_close_window()}
          </button>
        </div>
      </StepFooter>
    </div>
  )
}
