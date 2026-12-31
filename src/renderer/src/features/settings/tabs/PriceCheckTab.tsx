import type { AppSettings, ProfileSettingValue, RuntimeSettings } from '@shared/types'
import { PoeLoginButton } from './PoeLoginButton'
import { PriceCheckOverrides } from './PriceCheckOverrides'
import { HotkeyField } from '@renderer/components/primitives/HotkeyField'
import {
  getAdaptiveModeOptions,
  getAffixesPrecheckedOptions,
  getListedTimeOptions,
  getModHighlightOptions,
  getPriceOptions,
  normalizePriceOption,
  getResultsViewOptions,
  getStatusOptions,
  getTimelessSearchOptions,
} from '@renderer/shared/trade-settings'
import { RemoveButton } from '@renderer/components/RemoveButton'
import { SettingSelectBox } from '@renderer/components/primitives/SettingSelectBox'
import { SettingToggleBox } from '@renderer/components/primitives/SettingToggleBox'
import { m } from '@shared/paraglide/messages.js'
import { clampLiveVolume } from '@shared/trade-link/live-volume'

interface Props {
  settings: RuntimeSettings
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  updateProfile: <K extends 'tradePriceOption'>(key: K, value: ProfileSettingValue<K>) => Promise<void>
  tryHotkey: (hotkey: string, slot: { kind: 'pricecheck' }) => boolean
}

export function PriceCheckTab({ settings, update, updateProfile, tryHotkey }: Props): JSX.Element {
  // Each of these only does something while the ones before it are on.
  const linkOn = settings.tradeLinkEnabled ?? true
  const firefoxOrigins = settings.tradeLinkFirefoxOrigins ?? []
  const notifyOn = linkOn && (settings.liveNotifyEnabled ?? true)
  const soundOn = notifyOn && (settings.liveNotifySound ?? true)
  const volume = clampLiveVolume(settings.liveNotifyVolume)
  return (
    <>
      <div className="settings-section-title mt-3">{m.settings_pc_trade_settings()}</div>
      {/* Group the two top rows tighter than the outer section gap, matching Defaults. */}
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

      <div className="settings-section-title mt-3">{m.settings_pc_defaults()}</div>

      <div className="grid grid-cols-2 gap-x-2 gap-y-[10px]">
        <SettingSelectBox
          label={m.settings_pc_trade_listings()}
          value={settings.tradeStatus ?? 'securable'}
          options={getStatusOptions()}
          onChange={(v) => update('tradeStatus', v)}
        />
        <SettingSelectBox
          label={m.settings_pc_buyout_currency()}
          value={normalizePriceOption(settings.activeProfile?.tradePriceOption, settings.poeVersion ?? 1)}
          options={getPriceOptions(settings.poeVersion ?? 1)}
          onChange={(v) => updateProfile('tradePriceOption', v)}
        />
        <SettingSelectBox
          label={m.settings_pc_listing_time()}
          value={settings.tradeDefaultListedTime ?? ''}
          options={getListedTimeOptions()}
          onChange={(v) => update('tradeDefaultListedTime', v)}
        />
        <SettingSelectBox
          label={m.settings_pc_results_view()}
          value={settings.tradeResultsView ?? 'default'}
          options={getResultsViewOptions()}
          onChange={(v) => update('tradeResultsView', v)}
        />
        <SettingToggleBox
          label={m.settings_pc_collapse_listings()}
          checked={settings.tradeCollapseListings ?? true}
          onChange={(val) => update('tradeCollapseListings', val)}
        />
        <section>
          <label>{m.settings_pc_default_percent()}</label>
          <div className="setting-box mt-[2px] min-h-[40px] flex items-center gap-[10px]">
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={settings.priceCheckDefaultPercent ?? 90}
              onChange={(e) => update('priceCheckDefaultPercent', parseInt(e.target.value, 10))}
              className="flex-1"
            />
            <span className="text-[13px] font-semibold text-text min-w-[36px] text-right">
              {settings.priceCheckDefaultPercent ?? 90}%
            </span>
          </div>
        </section>
        <SettingSelectBox
          label={m.settings_pc_adaptive_defaults()}
          value={settings.adaptiveDefaultsMode ?? 'eager'}
          options={getAdaptiveModeOptions()}
          onChange={(v) => update('adaptiveDefaultsMode', v)}
        />
        <SettingSelectBox
          label={m.settings_pc_affixes_prechecked()}
          value={settings.tradeAffixesPrechecked ?? 'default'}
          options={getAffixesPrecheckedOptions()}
          onChange={(v) => update('tradeAffixesPrechecked', v)}
        />
      </div>

      <div className="settings-section-title mt-3">{m.settings_pc_search_behavior()}</div>

      {/* Most useful first. items-end keeps the boxes in a row aligned when one label wraps. */}
      <div className="grid grid-cols-2 items-end gap-x-2 gap-y-[10px]">
        <SettingToggleBox
          label={m.settings_pc_never_autosearch()}
          checked={settings.tradeNeverAutoSearch ?? false}
          onChange={(val) => update('tradeNeverAutoSearch', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_search_on_hover()}
          checked={settings.tradeSearchOnHover ?? true}
          onChange={(val) => update('tradeSearchOnHover', val)}
        />
        <SettingSelectBox
          label={m.settings_pc_mods_highlighted()}
          value={settings.tradeModHighlight ?? 'none'}
          options={getModHighlightOptions()}
          onChange={(v) => update('tradeModHighlight', v)}
        />
        <SettingToggleBox
          label={m.settings_pc_show_nudger()}
          checked={settings.tradeShowNudger ?? false}
          onChange={(val) => update('tradeShowNudger', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_keep_unchecked()}
          checked={settings.tradeKeepUncheckedVisible ?? false}
          onChange={(val) => update('tradeKeepUncheckedVisible', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_show_search_labels()}
          checked={settings.tradeShowSearchLabels ?? true}
          onChange={(val) => update('tradeShowSearchLabels', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_no_fade_unchecked()}
          checked={settings.tradeNoFadeUnchecked ?? false}
          onChange={(val) => update('tradeNoFadeUnchecked', val)}
        />
      </div>

      <div className="settings-section-title mt-3">{m.settings_pc_game_specific()}</div>

      <div className="grid grid-cols-2 items-end gap-x-2 gap-y-[10px]">
        <SettingToggleBox
          label={m.settings_pc_crafting_ready()}
          checked={settings.tradePoe2CraftingReadyDefault ?? true}
          onChange={(val) => update('tradePoe2CraftingReadyDefault', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_show_bonded_mods()}
          checked={settings.tradeShowBondedMods ?? false}
          onChange={(val) => update('tradeShowBondedMods', val)}
        />
        <SettingSelectBox
          label={m.settings_pc_timeless_search()}
          value={settings.tradeTimelessSearch ?? 'seed'}
          options={getTimelessSearchOptions()}
          onChange={(v) => update('tradeTimelessSearch', v)}
        />
      </div>

      <div className="settings-section-title mt-3">{m.settings_pc_trade_link_heading()}</div>

      <div className="grid grid-cols-2 items-end gap-x-2 gap-y-[10px]">
        <SettingToggleBox
          label={m.settings_pc_trade_link()}
          checked={linkOn}
          onChange={(val) => update('tradeLinkEnabled', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_live_notify()}
          checked={settings.liveNotifyEnabled ?? true}
          disabled={!linkOn}
          onChange={(val) => update('liveNotifyEnabled', val)}
        />
        <SettingToggleBox
          label={m.settings_pc_live_sound()}
          checked={settings.liveNotifySound ?? true}
          disabled={!notifyOn}
          onChange={(val) => update('liveNotifySound', val)}
        />
        <section>
          <label htmlFor="live-notify-volume">{m.settings_pc_live_volume()}</label>
          <div className="setting-box mt-[2px] min-h-[40px] flex items-center gap-[10px]">
            <input
              id="live-notify-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              disabled={!soundOn}
              onChange={(e) => update('liveNotifyVolume', parseInt(e.target.value, 10))}
              className="flex-1 disabled:opacity-30 disabled:cursor-default"
            />
            <span
              className={`text-[13px] font-semibold min-w-[36px] text-right ${soundOn ? 'text-text' : 'text-text-dim'}`}
            >
              {volume}%
            </span>
          </div>
        </section>
        {firefoxOrigins.length > 0 && (
          <ul className="col-span-2 flex flex-col gap-[4px] list-none m-0 p-0">
            {firefoxOrigins.map((origin) => {
              // Firefox's own random id for the install. The start is enough to tell two apart.
              const id = origin.replace('moz-extension://', '').slice(0, 8)
              return (
                <li key={origin} className="setting-box !cursor-default">
                  {m.settings_pc_trade_link_firefox({ id })}
                  <RemoveButton
                    label={m.settings_pc_trade_link_disconnect({ id })}
                    onClick={() =>
                      update(
                        'tradeLinkFirefoxOrigins',
                        firefoxOrigins.filter((o) => o !== origin),
                      )
                    }
                  />
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <PriceCheckOverrides poeVersion={settings.poeVersion ?? 1} />
    </>
  )
}
