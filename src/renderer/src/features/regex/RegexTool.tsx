import { RegexGenerator } from './RegexGenerator'
import type { AppSettings, RuntimeSettings } from '@shared/types'
import type { HotkeySlot } from '../../components/primitives/hotkey-collisions'

interface Props {
  initialSaveOpen?: boolean
  settings: RuntimeSettings
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  tryHotkey: (hotkey: string, slot: HotkeySlot) => boolean
}

export function RegexTool(props: Props): JSX.Element {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <RegexGenerator {...props} />
    </div>
  )
}
