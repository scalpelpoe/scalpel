import type { AppSettings, RuntimeSettings } from '@shared/types'
import { ErrorBanner } from '@renderer/components/ErrorBanner'
import { createTryHotkey } from '@renderer/components/primitives/hotkey-collisions'
import { useInstalledPluginIds } from '@renderer/plugins/use-installed-plugin-ids'
import { PriceCheckBasics } from '@renderer/features/settings/tabs/PriceCheckBasics'
import { m } from '@shared/paraglide/messages.js'
import { NavButtons } from '../NavButtons'
import { StepHeader } from '../StepHeader'
import { useStepError } from '../use-step-error'
import { WasdHotkeyTip } from './shared'

export function TradeStep({
  settings,
  onUpdate,
  onNext,
  onBack,
  stepNum,
  totalSteps,
  onBackToSettings,
  showWasdTip,
}: {
  settings: RuntimeSettings
  onUpdate: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  onNext: () => void
  onBack: () => void
  stepNum: number
  totalSteps: number
  onBackToSettings?: () => void
  showWasdTip?: boolean
}): JSX.Element {
  const { error, tone, showError } = useStepError()
  const installedPluginIds = useInstalledPluginIds()
  const tryHotkey = createTryHotkey(
    () => settings,
    settings.poeVersion ?? 1,
    showError,
    () => installedPluginIds,
  )

  return (
    <div>
      <ErrorBanner message={error} tone={tone} inline />
      <StepHeader
        stepNum={stepNum}
        totalSteps={totalSteps}
        title={m.onb_trade_page_title()}
        subtitle={m.onb_trade_page_subtitle()}
      />
      <PriceCheckBasics settings={settings} update={onUpdate} tryHotkey={tryHotkey} />
      <WasdHotkeyTip show={showWasdTip} />
      <NavButtons
        onBack={onBack}
        onNext={onNext}
        secondaryLabel={m.onb_skip_for_now()}
        onSecondary={onNext}
        onBackToSettings={onBackToSettings}
      />
    </div>
  )
}
