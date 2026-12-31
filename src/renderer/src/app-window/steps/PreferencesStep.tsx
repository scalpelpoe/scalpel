import type { AppSettings, RuntimeSettings } from '@shared/types'
import { Toggle } from '../../components/Toggle'
import { NavButtons } from '../NavButtons'
import { StepHeader } from '../StepHeader'
import { m } from '@shared/paraglide/messages.js'
import { PRESETS } from '@shared/theme/presets'
import { ThemePresetGrid, applyThemePreset } from '@renderer/shared/ThemePresetGrid'
import { OpenSideSelector } from '@renderer/shared/OpenSideSelector'

export function PreferencesStep({
  settings,
  onUpdate,
  onNext,
  onBack,
  stepNum,
  totalSteps,
  onBackToSettings,
}: {
  settings: RuntimeSettings
  onUpdate: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  onNext: () => void
  onBack: () => void
  stepNum: number
  totalSteps: number
  onBackToSettings?: () => void
}): JSX.Element {
  // The joke theme and the custom-palette editor stay in Settings. With
  // `flashbang` dropped this is 8 presets, which lays out as two rows of four.
  const onboardingPresets = PRESETS.filter((p) => p.id !== 'flashbang')
  return (
    <div>
      <StepHeader
        stepNum={stepNum}
        totalSteps={totalSteps}
        title={m.onb_prefs_title()}
        subtitle={m.onb_prefs_subtitle()}
      />
      <div className="flex flex-col gap-5">
        <section>
          <label className="text-xs text-text">{m.onb_prefs_theme()}</label>
          <ThemePresetGrid
            presets={onboardingPresets}
            selectedId={settings.themeId}
            onSelect={(id) => applyThemePreset(id, settings, onUpdate)}
          />
        </section>

        <section>
          <label className="text-xs text-text">{m.onb_prefs_open_side()}</label>
          <OpenSideSelector value={settings.openSide} onChange={(v) => onUpdate('openSide', v)} />
        </section>

        {settings.platform !== 'linux' && (
          <section>
            <div
              onClick={() => onUpdate('closeOnClickOutside', !settings.closeOnClickOutside)}
              className="flex items-center gap-[10px] cursor-pointer select-none"
            >
              <Toggle checked={settings.closeOnClickOutside} onChange={(val) => onUpdate('closeOnClickOutside', val)} />
              <span className="text-xs text-text">{m.settings_close_on_click_outside()}</span>
            </div>
          </section>
        )}

        <section>
          <div
            onClick={() => onUpdate('reloadOnSave', !settings.reloadOnSave)}
            className="flex items-center gap-[10px] cursor-pointer select-none"
          >
            <Toggle checked={settings.reloadOnSave} onChange={(val) => onUpdate('reloadOnSave', val)} />
            <span className="text-xs text-text">{m.onb_prefs_reload()}</span>
          </div>
        </section>
      </div>
      <NavButtons onBack={onBack} onNext={onNext} onBackToSettings={onBackToSettings} />
    </div>
  )
}
