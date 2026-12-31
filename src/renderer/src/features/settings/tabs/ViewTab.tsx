import { useEffect, useId, useState } from 'react'
import type { AppSettings, HideableTabKey, RuntimeSettings } from '@shared/types'
import { ScrubInput } from '@renderer/components/primitives/ScrubInput'
import { SettingToggleBox } from '@renderer/components/primitives/SettingToggleBox'
import { ThemeSettings } from './ThemeSettings'
import { InfoHint } from '@renderer/shared/InfoHint'
import { OpenSideSelector } from '@renderer/shared/OpenSideSelector'
import { Setting, CloseSmall, Buy, Filter, AllApplication } from '@icon-park/react'
import { getGameFeatures } from '@shared/game-features'
import { DIV_CARD_ICON_URL, IP } from '@renderer/shared/constants'
import dustIconAsset from '@renderer/assets/currency/thaumaturgic-dust.png'
import poereIcon from '@renderer/assets/other/poere-logo.svg'
import { m } from '@shared/paraglide/messages.js'
import { applyFontScale } from '@renderer/shared/apply-theme'
import type { PanelLayout } from '@renderer/overlay/size'

interface Props {
  layout?: PanelLayout
  settings: RuntimeSettings
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  updateMany: (patch: Partial<AppSettings>) => void
}

const SCALE_PRESETS = [0.75, 1, 1.25, 1.5, 2] as const
const FONT_SCALE_PRESETS = [1, 1.1, 1.25, 1.5, 2] as const
const SCALE_BUTTON = 'text-[12px] px-3 py-1.5 text-text aria-pressed:bg-accent aria-pressed:text-bg-solid'

const TAB_BUTTON_BASE = 'tab-visibility relative w-[30px] h-[30px] flex items-center justify-center'
// Hidden tabs also show a slash so the preview works without colour.
// Active = accent gold (matches the active state in the actual TitleBar buttons).
// Hidden = muted red. Ineligible = neutral grey for Settings/Close.
const TAB_FILL_ON = 'var(--accent)'
const TAB_FILL_OFF = 'color-mix(in srgb, var(--danger) 85%, transparent)'
const TAB_FILL_FIXED = 'rgba(255,255,255,0.12)'

function SizeControl({
  label,
  value,
  min,
  max,
  allowZero,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  allowZero?: boolean
  onChange: (next: number) => void
}): JSX.Element {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <span className="text-[11px] text-text">{label}</span>
      <ScrubInput
        label={label}
        value={value}
        min={min}
        max={max}
        allowZero={allowZero}
        onChange={(next) => {
          if (next != null || allowZero) onChange(next ?? 0)
        }}
      />
    </div>
  )
}

export function ViewTab({ settings, update, updateMany, layout }: Props): JSX.Element {
  // Custom scale mode is auto-enabled when the saved scale isn't one of the presets,
  // and toggled by the Custom/preset buttons otherwise.
  const [customScale, setCustomScale] = useState<boolean>(
    !(SCALE_PRESETS as readonly number[]).includes(settings.overlayScale),
  )
  const defaultZoom = layout?.zoom ?? settings.overlayScale
  // Content zoom overrides the scale, so clear it or the text would ignore the new scale.
  const setOverlayScale = (scale: number): void =>
    updateMany({ overlayScale: scale, ...(settings.overlayZoom != null && { overlayZoom: null }) })
  const fontScale = settings.fontScale ?? 1
  const { width, height } = settings.overlaySize ?? {}
  const dockInset = settings.poe2DockInset ?? {}
  const dockHintId = useId()
  const [customFontScale, setCustomFontScale] = useState<boolean>(
    !(FONT_SCALE_PRESETS as readonly number[]).includes(fontScale),
  )
  // The settings broadcast skips the sending window, so apply locally too.
  const setFontScale = (scale: number): void => {
    applyFontScale(scale)
    update('fontScale', scale)
  }

  // Show/Hide Tabs registry. Order matches the title bar (left-to-right). Features-gated
  // tabs only render if the current PoE version supports them, mirroring TitleBar
  // behavior -- if dust explorer isn't available for this game, there's nothing to toggle.
  const features = getGameFeatures(settings.poeVersion)
  const hidden = new Set<HideableTabKey>(settings.hiddenTabs ?? [])
  const toggleHidden = (key: HideableTabKey): void => {
    const next = new Set(hidden)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    update('hiddenTabs', [...next])
  }

  // Plugin-contributed tabs are dynamic, so they're fetched from the main-side
  // registry (works identically in the overlay and the standalone app window)
  // rather than hardcoded like the built-in tabs above.
  const [pluginTabs, setPluginTabs] = useState<Array<{ pluginId: string; label: string; icon: string }>>([])
  useEffect(() => {
    let alive = true
    const load = (): void => {
      void window.api.pluginListRegisteredTabs().then((tabs) => {
        if (alive) setPluginTabs(tabs)
      })
    }
    load()
    const off = window.api.onPluginTabsChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [])

  const hiddenPlugins = new Set<string>(settings.hiddenPluginTabIds ?? [])
  const togglePluginHidden = (id: string): void => {
    const next = new Set(hiddenPlugins)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    update('hiddenPluginTabIds', [...next])
  }

  const TOGGLEABLE: Array<{ key: HideableTabKey; icon: React.ReactNode; title: string; show: boolean }> = [
    { key: 'item', icon: <Filter size={16} {...IP} />, title: m.feature_filter_editor(), show: true },
    { key: 'pricecheck', icon: <Buy size={16} {...IP} />, title: m.feature_price_checker(), show: true },
    {
      key: 'dust',
      icon: <img src={dustIconAsset} alt="" className="w-[18px] h-[18px] object-contain" />,
      title: m.feature_dust_explorer(),
      show: features.dustExplorer,
    },
    {
      key: 'divcards',
      icon: <img src={DIV_CARD_ICON_URL} alt="" className="w-[18px] h-[18px] object-contain" />,
      title: m.feature_div_card_explorer(),
      show: features.divCards,
    },
    {
      key: 'regex',
      icon: <img src={poereIcon} alt="" className="w-[18px] h-[18px] object-contain" />,
      title: m.feature_regex_tool(),
      show: features.regexTool,
    },
    { key: 'extras', icon: <AllApplication size={16} {...IP} />, title: m.feature_extra_features(), show: true },
  ]

  // Settings and Close get a grey border in the preview row -- they exist in the title
  // bar but the user can't hide them.
  const FIXED_PREVIEW: Array<{ icon: React.ReactNode; title: string }> = [
    { icon: <Setting size={16} {...IP} />, title: m.settings_tab_settings_always() },
    { icon: <CloseSmall size={16} {...IP} />, title: m.settings_tab_close_always() },
  ]

  return (
    <>
      <div className="settings-section-title mt-3">{m.settings_customize_view()}</div>

      <section>
        <label>{m.settings_show_hide_tabs()}</label>
        <div className="flex flex-wrap gap-1.5 mt-[6px] items-center">
          {TOGGLEABLE.filter((t) => t.show).map((t) => {
            const isHidden = hidden.has(t.key)
            // poere logo is a fixed-color SVG, so we darken it via a brightness filter
            // when the button is in the gold "on" state -- mirrors TitleBar.tsx behavior
            // for the regex tab so the logo stays legible against the gold background.
            const darkenPoere = t.key === 'regex' && !isHidden
            return (
              <button
                key={t.key}
                aria-pressed={!isHidden}
                aria-label={t.title}
                onClick={() => toggleHidden(t.key)}
                title={t.title}
                className={TAB_BUTTON_BASE}
                style={{
                  background: isHidden ? TAB_FILL_OFF : TAB_FILL_ON,
                  // Dark glyph on the gold "on" fill (matches active TitleBar look),
                  // white on the red "off" fill so the icon stays legible.
                  color: isHidden ? '#fff' : 'var(--bg-solid)',
                  border: 'none',
                }}
              >
                <span style={darkenPoere ? { filter: 'brightness(0.1)', display: 'flex' } : undefined}>{t.icon}</span>
              </button>
            )
          })}
          {pluginTabs.map((t) => {
            const isHidden = hiddenPlugins.has(t.pluginId)
            return (
              <button
                key={t.pluginId}
                aria-pressed={!isHidden}
                aria-label={t.label}
                onClick={() => togglePluginHidden(t.pluginId)}
                title={t.label}
                className={`${TAB_BUTTON_BASE} [&_svg]:w-4 [&_svg]:h-4 [&_svg]:block`}
                style={{
                  background: isHidden ? TAB_FILL_OFF : TAB_FILL_ON,
                  color: isHidden ? '#fff' : 'var(--bg-solid)',
                  border: 'none',
                }}
                dangerouslySetInnerHTML={{ __html: t.icon }}
              />
            )
          })}
          {FIXED_PREVIEW.map((b) => (
            <button
              key={b.title}
              disabled
              title={b.title}
              className={`${TAB_BUTTON_BASE} cursor-default`}
              style={{
                background: TAB_FILL_FIXED,
                color: 'var(--text-dim)',
                border: 'none',
              }}
            >
              {b.icon}
            </button>
          ))}
        </div>
      </section>

      {/* Open side (mount side at scan time; doesn't affect dragging) */}
      <section>
        <label>{m.settings_open_scalpel_on()}</label>
        <OpenSideSelector value={settings.openSide} onChange={(v) => update('openSide', v)} />
      </section>

      <SettingToggleBox
        label={m.settings_price_marker()}
        checked={settings.priceCheckMarker ?? true}
        onChange={(val) => update('priceCheckMarker', val)}
      />

      {/* Close on click outside */}
      {settings.platform !== 'linux' && (
        <SettingToggleBox
          label={m.settings_close_on_click_outside()}
          checked={settings.closeOnClickOutside}
          onChange={(val) => update('closeOnClickOutside', val)}
        />
      )}
      <SettingToggleBox
        label={m.settings_currency_names()}
        checked={settings.currencyLabelsAsText}
        onChange={(val) => update('currencyLabelsAsText', val)}
      />

      <div className="settings-section-title mt-3">{m.settings_size_scale()}</div>

      {/* Turning this off hides the grips and stops zoom, but keeps the saved size. */}
      <SettingToggleBox
        label={m.settings_overlay_resize_zoom()}
        hint={m.settings_overlay_zoom_hint()}
        checked={settings.overlayResizable ?? false}
        onChange={(val) => update('overlayResizable', val)}
        action={
          (width || height) && (
            <button type="button" className="text-[11px] px-3 py-1" onClick={() => update('overlaySize', {})}>
              {m.settings_overlay_reset()}
            </button>
          )
        }
      >
        {settings.overlayResizable && settings.overlayZoom != null && (
          <div className="flex justify-end px-3 pb-2">
            <button
              type="button"
              className="text-[11px] px-3 py-1 tabular-nums"
              onClick={() => update('overlayZoom', null)}
            >
              {m.settings_overlay_zoom_reset()} ({Math.round(defaultZoom * 100)}%)
            </button>
          </div>
        )}
        {/* Only the overlay knows the current size and available game bounds. */}
        {layout && settings.overlayResizable && (
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1.5 px-3 pb-2">
            <SizeControl
              label={m.settings_width()}
              value={layout.width}
              min={layout.minWidth}
              max={layout.maxWidth}
              onChange={(next) => update('overlaySize', { ...settings.overlaySize, width: next })}
            />
            <SizeControl
              label={m.settings_max_height()}
              value={layout.maxHeight}
              min={layout.minHeight}
              max={layout.fitHeight}
              onChange={(next) => update('overlaySize', { ...settings.overlaySize, height: next })}
            />
          </div>
        )}
      </SettingToggleBox>

      {/* Overlay scale sizes the whole overlay. Ctrl+wheel zoom only sizes the content. */}
      <section>
        <label>{m.settings_overlay_scale()}</label>
        <div
          role="group"
          aria-label={m.settings_overlay_scale()}
          className="flex flex-wrap items-center gap-1.5 mt-[6px]"
        >
          {SCALE_PRESETS.map((scale) => (
            <button
              key={scale}
              aria-pressed={!customScale && settings.overlayScale === scale}
              onClick={() => {
                setCustomScale(false)
                setOverlayScale(scale)
              }}
              className={SCALE_BUTTON}
            >
              {Math.round(scale * 100)}%
            </button>
          ))}
          <button onClick={() => setCustomScale(true)} aria-pressed={customScale} className={SCALE_BUTTON}>
            {m.common_custom()}
          </button>
          {customScale && (
            <ScrubInput
              label={m.settings_overlay_scale()}
              value={Math.round(settings.overlayScale * 100)}
              onChange={(v) => {
                if (v != null) setOverlayScale(v / 100)
              }}
              min={50}
              max={300}
              step={5}
              suffix="%"
            />
          )}
        </div>
      </section>

      {/* Font scale is independent of panel zoom. */}
      <section>
        <label>{m.settings_font_scale()}</label>
        <div role="group" aria-label={m.settings_font_scale()} className="flex flex-wrap items-center gap-1.5 mt-[6px]">
          {FONT_SCALE_PRESETS.map((scale) => (
            <button
              key={scale}
              aria-pressed={!customFontScale && fontScale === scale}
              onClick={() => {
                setCustomFontScale(false)
                setFontScale(scale)
              }}
              className={SCALE_BUTTON}
            >
              {Math.round(scale * 100)}%
            </button>
          ))}
          <button onClick={() => setCustomFontScale(true)} aria-pressed={customFontScale} className={SCALE_BUTTON}>
            {m.common_custom()}
          </button>
          {customFontScale && (
            <ScrubInput
              label={m.settings_font_scale()}
              value={Math.round(fontScale * 100)}
              onChange={(v) => {
                if (v != null) setFontScale(v / 100)
              }}
              min={75}
              max={200}
              step={5}
              suffix="%"
            />
          )}
        </div>
      </section>

      {/* PoE2 only: the controller UI's side panels are wider, so the overlay may have to dock further in. */}
      {features.controllerDock && (
        <section>
          <div>
            <label>{m.settings_dock_inset()}</label>
            <InfoHint id={dockHintId} text={m.settings_dock_inset_hint()} />
          </div>
          <div
            role="group"
            aria-label={m.settings_dock_inset()}
            aria-describedby={dockHintId}
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-[6px]"
          >
            {(['left', 'right'] as const).map((side) => (
              <SizeControl
                key={side}
                label={side === 'left' ? m.settings_dock_left() : m.settings_dock_right()}
                value={dockInset[side] ?? 0}
                min={-100}
                max={400}
                allowZero
                onChange={(next) => update('poe2DockInset', { ...dockInset, [side]: next })}
              />
            ))}
            {(!!dockInset.left || !!dockInset.right) && (
              <button type="button" className="text-[11px] px-3 py-1" onClick={() => update('poe2DockInset', {})}>
                {m.settings_overlay_reset()}
              </button>
            )}
          </div>
        </section>
      )}

      <ThemeSettings settings={settings} update={update} updateMany={updateMany} />
    </>
  )
}
