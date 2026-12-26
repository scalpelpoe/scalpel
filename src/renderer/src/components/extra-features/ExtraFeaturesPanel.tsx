import type { AppSettings, ProfileSettingKey, ProfileSettingValue, RuntimeSettings } from '@shared/types'
import { SCALPEL_TRADE_FIREFOX_URL, SCALPEL_TRADE_STORE_URL } from '@shared/endpoints'
import { HotkeyField } from '../primitives/HotkeyField'
import type { HotkeySlot } from '../primitives/hotkey-collisions'
import { narrowScopeForCrossGameConflict } from '../primitives/hotkey-collisions'
import { appMacroEffectiveScope, scopeAppliesTo } from '@shared/macro-scope'
import { resetRegexRemotePositions } from '../../shared/platform/api/regex'
import { usePoeVersion } from '../../shared/poe-version-context'
import cheatSheetsArt from '../../assets/extra-features/cheat.png'
import regexRemoteArt from '../../assets/extra-features/remote.png'
import streamArt from '../../assets/extra-features/stream.png'
import tradeArt from '../../assets/extra-features/trade.png'
import whiteboardArt from '../../assets/extra-features/whiteboard.png'
import pluginsArt from '../../assets/extra-features/Plugin.png'
import { m } from '@shared/paraglide/messages.js'

interface Props {
  settings: RuntimeSettings
  /** Profile updates (cheat-sheet hotkey) flow back through here. */
  onSettingsChange: (s: RuntimeSettings) => void
  /** App-level setting writer (appMacros). Mirrors SettingsPanel's `update`. */
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  /** Shared hotkey collision guard. */
  tryHotkey: (hotkey: string, slot: HotkeySlot) => boolean
  /** Open the Settings panel focused on a specific sub-tab. */
  onOpenSettingsTab: (tab: string) => void
  /** Hide this tab (adds 'extras' to hiddenTabs) and navigate away. */
  onHideTab: () => void
}

type AppMacroAction = 'toggleRegexRemote' | 'toggleWhiteboard'

export function ExtraFeaturesPanel({
  settings,
  onSettingsChange,
  update,
  tryHotkey,
  onOpenSettingsTab,
  onHideTab,
}: Props): JSX.Element {
  const currentGame = usePoeVersion()
  const cheatSheets = settings.activeProfile?.cheatSheets ?? { globalHotkey: '', categories: [] }

  // Mirrors SettingsPanel.updateProfile: write the profile setting for the
  // active game, then lift the returned RuntimeSettings back to the parent.
  const updateProfile = async <K extends ProfileSettingKey>(key: K, value: ProfileSettingValue<K>): Promise<void> => {
    const variant = settings.poeVersion === 2 ? 2 : 1
    const updated = await window.api.setProfileSettingForGame(variant, key, value)
    onSettingsChange(updated)
  }

  // Find the appMacros index whose action matches and applies to the current
  // game (mirrors MacrosTab's visibleAppMacros filter). -1 when none exists.
  const findMacroIndex = (action: AppMacroAction): number =>
    (settings.appMacros ?? []).findIndex(
      (mac) => mac.action === action && scopeAppliesTo(appMacroEffectiveScope(mac), currentGame),
    )

  // Read the current hotkey for an app-macro feature.
  const macroHotkey = (action: AppMacroAction): string => {
    const i = findMacroIndex(action)
    return i >= 0 ? ((settings.appMacros ?? [])[i]?.hotkey ?? '') : ''
  }

  // Write a hotkey for an app-macro feature: edit in place if a row exists,
  // otherwise append a new row. Identical collision + scope handling to MacrosTab.
  const setMacroHotkey = (action: AppMacroAction, hotkey: string): void => {
    const existing = findMacroIndex(action)
    const slotIndex = existing >= 0 ? existing : (settings.appMacros ?? []).length
    if (!tryHotkey(hotkey, { kind: 'appmacro', index: slotIndex })) return
    const scope = narrowScopeForCrossGameConflict(settings, hotkey, { kind: 'appmacro', index: slotIndex }, currentGame)
    const macros = [...(settings.appMacros ?? [])]
    if (existing >= 0) macros[existing] = { ...macros[existing], hotkey, scope }
    else macros.push({ action, hotkey, scope })
    update('appMacros', macros)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="section-title">{m.extras_heading()}</h2>
      </div>

      <FeatureCard
        icon={<img src={pluginsArt} alt="" className="w-full h-full object-cover rounded" />}
        title={m.extras_plugins_title()}
        blurb={m.extras_plugins_blurb()}
        bgArt={pluginsArt}
      >
        <CardLink label={m.extras_plugins_link()} onClick={() => onOpenSettingsTab('plugins')} />
      </FeatureCard>

      <FeatureCard
        icon={<img src={tradeArt} alt="" className="w-full h-full object-cover rounded" />}
        title={m.extras_trade_title()}
        blurb={m.extras_trade_blurb()}
        bgArt={tradeArt}
      >
        <div className="flex flex-wrap justify-end">
          <CardLink label={m.extras_trade_link()} onClick={() => window.api.openExternal(SCALPEL_TRADE_STORE_URL)} />
          <CardLink
            label={m.extras_trade_link_firefox()}
            onClick={() => window.api.openExternal(SCALPEL_TRADE_FIREFOX_URL)}
          />
        </div>
      </FeatureCard>

      <FeatureCard
        icon={<img src={streamArt} alt="" className="w-full h-full object-cover rounded" />}
        title={m.extras_stream_title()}
        blurb={m.extras_stream_blurb()}
        bgArt={streamArt}
      >
        {/* The Stream settings tab only exists while Scalpel is on PoE2. */}
        {currentGame === 2 ? (
          <CardLink label={m.extras_stream_link()} onClick={() => onOpenSettingsTab('stream')} />
        ) : (
          <span className="text-[11px] text-text-dim self-end px-3 py-1.5">{m.extras_stream_poe2_only()}</span>
        )}
      </FeatureCard>

      <FeatureCard
        icon={<img src={whiteboardArt} alt="" className="w-full h-full object-cover rounded" />}
        title={m.extras_whiteboard_title()}
        blurb={m.extras_whiteboard_blurb()}
        bgArt={whiteboardArt}
      >
        <HotkeyField value={macroHotkey('toggleWhiteboard')} onChange={(h) => setMacroHotkey('toggleWhiteboard', h)} />
      </FeatureCard>

      <FeatureCard
        icon={<img src={cheatSheetsArt} alt="" className="w-full h-full object-cover rounded" />}
        title={m.extras_cheat_sheets_title()}
        blurb={m.extras_cheat_sheets_blurb()}
        bgArt={cheatSheetsArt}
        bgArtOpacity={0.2}
        bgMaskImage="linear-gradient(to right, black 0%, black 33%, transparent 65%)"
      >
        <HotkeyField
          value={cheatSheets.globalHotkey}
          onChange={(hotkey) => {
            if (!tryHotkey(hotkey, { kind: 'cheatsheet-global' })) return
            void updateProfile('cheatSheets', { ...cheatSheets, globalHotkey: hotkey })
          }}
        />
        <CardLink label={m.extras_cheat_sheets_link()} onClick={() => onOpenSettingsTab('cheatsheets')} />
      </FeatureCard>

      <FeatureCard
        icon={<img src={regexRemoteArt} alt="" className="w-full h-full object-cover rounded" />}
        title={m.extras_regex_remote_title()}
        blurb={m.extras_regex_remote_blurb()}
        bgArt={regexRemoteArt}
      >
        <HotkeyField
          value={macroHotkey('toggleRegexRemote')}
          onChange={(h) => setMacroHotkey('toggleRegexRemote', h)}
        />
        <button
          onClick={() => resetRegexRemotePositions()}
          className="btn-ghost text-[11px] text-text-dim hover:text-text self-end px-3 py-1.5"
        >
          {m.extras_reset_pads()}
        </button>
      </FeatureCard>

      <div className="bg-bg-card rounded px-3 py-2 flex items-center justify-start gap-2">
        <button onClick={onHideTab} className="text-[11px] text-text-dim px-3 py-1.5">
          {m.extras_hide_tab()}
        </button>
        <span className="text-[10px] text-text-dim opacity-70">{m.extras_hide_tab_hint()}</span>
      </div>
    </div>
  )
}

type FeatureCardProps = {
  icon: React.ReactNode
  title: string
  blurb: string
  /** Optional decorative art that bleeds off the left/top/bottom edges of the
   *  card and fades out toward the right (masked) so it never obscures the text. */
  bgArt?: string
  /** Per-card override for the bleed-art opacity. Defaults to the shared 0.34. */
  bgArtOpacity?: number
  bgMaskImage?: string
  children: React.ReactNode
}

function FeatureCard({
  icon,
  title,
  blurb,
  bgArt,
  bgArtOpacity = 0.34,
  bgMaskImage = 'linear-gradient(to right, black 0%, black 33%, transparent 75%)',
  children,
}: FeatureCardProps): JSX.Element {
  return (
    <div data-feature-card className="relative overflow-hidden bg-bg-card rounded p-3 flex flex-col gap-2.5">
      {bgArt && (
        <img
          src={bgArt}
          alt=""
          aria-hidden
          className="pointer-events-none select-none absolute left-[-15%] top-1/2 -translate-y-1/2 h-[170%] w-auto max-w-none"
          style={{
            opacity: bgArtOpacity,
            filter: 'blur(2px)',
            WebkitMaskImage: bgMaskImage,
            maskImage: bgMaskImage,
          }}
        />
      )}
      <div className="relative z-[1] grid grid-cols-[40px_1fr] gap-3 items-start">
        <div className="w-10 h-10 flex items-center justify-center rounded bg-black/20 text-accent overflow-hidden">
          {icon}
        </div>
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="text-[13px] font-semibold">{title}</div>
          <div className="text-[11px] text-text-dim leading-snug">{blurb}</div>
        </div>
      </div>
      <div className="relative z-[1] flex flex-col gap-2">{children}</div>
    </div>
  )
}

function CardLink({ label, onClick }: { label: string; onClick: () => void }): JSX.Element {
  return (
    <button onClick={onClick} className="text-[11px] text-accent self-end px-3 py-1.5">
      {label}
    </button>
  )
}
