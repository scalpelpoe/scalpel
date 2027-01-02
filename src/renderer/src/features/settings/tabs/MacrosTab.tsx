import { useEffect, useState } from 'react'
import type { AppSettings, RegexPreset, RuntimeSettings } from '@shared/types'
import { Toggle } from '@renderer/components/Toggle'
import { HotkeyTip } from '@renderer/components/HotkeyTip'
import { RemoveButton } from '@renderer/components/RemoveButton'
import { HotkeyRecorder } from '@renderer/components/primitives/HotkeyRecorder'
import { CommandInput } from './CommandInput'
import { APP_MACRO_DEFS } from './utils'
import { SettingToggleBox } from '@renderer/components/primitives/SettingToggleBox'
import { SettingSelectBox } from '@renderer/components/primitives/SettingSelectBox'
import { chatCommandEffectiveScope, appMacroEffectiveScope, appMacroScope, scopeAppliesTo } from '@shared/macro-scope'
import { narrowScopeForCrossGameConflict, type HotkeySlot } from '@renderer/components/primitives/hotkey-collisions'
import { usePoeVersion } from '@renderer/shared/poe-version-context'
import { RADIAL_MACRO_ACTION, REGEX_RADIAL_MACRO_ACTION } from '@shared/contracts/radial'
import { RadialMenuSection } from './radial/RadialMenuSection'
import { m } from '@shared/paraglide/messages.js'

const STASH_SCROLL_MODIFIER_OPTIONS = [
  { value: 'Ctrl', label: 'Ctrl +' },
  { value: 'Shift', label: 'Shift +' },
  { value: 'Alt', label: 'Alt +' },
] as const

const WHEEL_CLICK_TOGGLE_KEY_OPTIONS = [
  { value: 'CapsLock', label: 'Caps Lock' },
  { value: 'ScrollLock', label: 'Scroll Lock' },
] as const

const wheelClickToggleOptions = () => [
  ...WHEEL_CLICK_TOGGLE_KEY_OPTIONS,
  { value: 'Hotkey' as const, label: m.settings_mac_wheel_click_custom_hotkey() },
]

const wheelClickButtonOptions = () => [
  { value: 'left' as const, label: m.settings_mac_wheel_click_left() },
  { value: 'right' as const, label: m.settings_mac_wheel_click_right() },
  { value: 'split' as const, label: m.settings_mac_wheel_click_split() },
]

/** Build a sorted list of saved regex presets for the hotkey dropdown.
 *  Each entry includes the preset's name (or a fallback from tags) and its id. */
function getPresetOptions(presets: RegexPreset[]): Array<{ id: string; label: string }> {
  return presets
    .map((p) => {
      const name = p.name?.trim()
      if (name) return { id: p.id, label: name }
      const customTags = (p.tags ?? []).filter((t) => !t.source || t.source === 'custom').map((t) => t.text)
      return { id: p.id, label: customTags.slice(0, 3).join(', ') || `Preset ${p.id.slice(0, 6)}` }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

/** A built-in Scalpel hotkey (filter / price check) rendered in the Macros tab's
 *  Scalpel Hotkeys section. Unlike the user-added app-macro rows it shows a fixed
 *  label instead of an action dropdown and has no remove control - the binding is
 *  a top-level setting, not a list entry. Still clearable via the recorder's X. */
function FixedHotkeyRow({
  value,
  label,
  onChange,
}: {
  value: string
  label: string
  onChange: (hotkey: string) => void
}): JSX.Element {
  return (
    <div className="flex gap-[6px] items-center bg-black/15 rounded p-[5px] min-w-0">
      <HotkeyRecorder value={value} onChange={onChange} className="w-[200px] shrink-0" clearable />
      <span className="font-mono text-[11px] text-text flex-1 min-w-0 truncate px-3 rounded bg-black/30 h-[34px] box-border flex items-center">
        {label}
      </span>
    </div>
  )
}

interface Props {
  settings: RuntimeSettings
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  /** Multi-key write in one state update. Required here because the radial
   *  menu's seeding path writes appMacros and radialMenu in the same tick, and
   *  two sequential update() calls would clobber each other (both spread the
   *  same stale settings object). */
  updateMany: (patch: Partial<AppSettings>) => void
  tryHotkey: (hotkey: string, slot: HotkeySlot) => boolean
}

export function MacrosTab({ settings, update, updateMany, tryHotkey }: Props): JSX.Element {
  const [presets, setPresets] = useState<RegexPreset[]>([])
  useEffect(() => {
    window.api.getRegexPresets().then(setPresets)
  }, [])
  useEffect(() => {
    return window.api.onRegexPresetsChanged(() => {
      void window.api.getRegexPresets().then(setPresets)
    })
  }, [])
  const [pluginHotkeys, setPluginHotkeys] = useState<Array<{ action: string; pluginId: string; label: string }>>([])
  useEffect(() => {
    void window.api.pluginListRegisteredHotkeys().then(setPluginHotkeys)
  }, [])
  useEffect(() => {
    return window.api.onPluginHotkeysChanged(() => {
      void window.api.pluginListRegisteredHotkeys().then(setPluginHotkeys)
    })
  }, [])
  // Installed plugin manifests, used to render the plugin's display name in the
  // hotkey dropdown rather than the hotkey-action label.
  const [installedPlugins, setInstalledPlugins] = useState<Array<{ id: string; name: string; iconUrl?: string }>>([])
  useEffect(() => {
    void window.api
      .listInstalledPlugins()
      .then((list) =>
        setInstalledPlugins(
          list.map((p) => ({ id: p.manifest.id, name: p.manifest.name, iconUrl: p.manifest.iconUrl })),
        ),
      )
  }, [])
  const getPluginName = (id: string): string => installedPlugins.find((p) => p.id === id)?.name ?? id
  // The manifest half of pluginSliceIcon. Already in hand from the fetch above,
  // which previously threw everything but the name away.
  const getPluginManifestIcon = (id: string): string | undefined => installedPlugins.find((p) => p.id === id)?.iconUrl
  const isPluginAction = (a: string): boolean => a.startsWith('plugin:') || a.startsWith('plugin-overlay:')
  const actionPluginId = (a: string): string =>
    a.startsWith('plugin-overlay:') ? a.slice('plugin-overlay:'.length) : a.slice('plugin:'.length)
  const pluginOptionLabel = (pluginId: string, label: string): string =>
    label ? `${getPluginName(pluginId)} - ${label}` : getPluginName(pluginId)
  const presetOptions = getPresetOptions(presets)
  const currentGame = usePoeVersion()

  // Build filtered chat command entries, retaining original indices for callbacks.
  // Empty-command rows always show (treated as 'both' by chatCommandEffectiveScope).
  const visibleChatCommands = (settings.chatCommands ?? [])
    .map((cmd, i) => ({ cmd, i }))
    .filter(({ cmd }) => scopeAppliesTo(chatCommandEffectiveScope(cmd), currentGame))

  // Build filtered app macro entries, retaining original indices for callbacks.
  // Plugin-prefixed actions are surfaced in their own Plugin Hotkeys section
  // below; the Scalpel Macros section only renders built-in app macros. The
  // radial menu's own binding lives in appMacros too but is owned by the Radial
  // Menu section, so it never gets a generic action-dropdown row here.
  const visibleAppMacros = (settings.appMacros ?? [])
    .map((macro, i) => ({ macro, i }))
    .filter(({ macro }) => !isPluginAction(macro.action))
    .filter(({ macro }) => macro.action !== RADIAL_MACRO_ACTION)
    .filter(({ macro }) => scopeAppliesTo(appMacroEffectiveScope(macro), currentGame))

  const regexRadial = visibleAppMacros.find(({ macro }) => macro.action === REGEX_RADIAL_MACRO_ACTION)
  const usedActions = new Set((settings.appMacros ?? []).map((macro) => macro.action))
  // A picker bound only in the other game leaves this game's slot free.
  if (!regexRadial) usedActions.delete(REGEX_RADIAL_MACRO_ACTION)

  const scopeForEdit = (action: string, hotkey: string, index: number) => {
    // Keep separate PoE1 and PoE2 bindings disjoint when either is rebound.
    if (
      action === REGEX_RADIAL_MACRO_ACTION &&
      settings.appMacros?.some((m, i) => i !== index && m.action === action)
    ) {
      return currentGame === 1 ? 'poe1' : 'poe2'
    }
    return narrowScopeForCrossGameConflict(settings, hotkey, { kind: 'appmacro', index }, currentGame)
  }

  // Plugin-hotkey rows: entries in appMacros whose action begins with 'plugin:' or 'plugin-overlay:'.
  const visiblePluginMacros = (settings.appMacros ?? [])
    .map((macro, i) => ({ macro, i }))
    .filter(({ macro }) => isPluginAction(macro.action))
  const pluginActionsInUse = new Set(visiblePluginMacros.map(({ macro }) => macro.action))
  const availablePluginsForNewRow = pluginHotkeys.filter((p) => !pluginActionsInUse.has(p.action))

  return (
    <>
      {/* PoE2 reads raw key state, so a bound key gets through even as part of a chord. It moves
          the character or fires a skill, and flips controller players to the keyboard UI. */}
      {currentGame === 2 && <HotkeyTip>{m.settings_mac_bound_keys_tip()}</HotkeyTip>}

      {/* Radial Menu */}
      <div className="settings-section-title mt-3">{m.settings_radial_title()}</div>
      <section>
        <RadialMenuSection
          settings={settings}
          update={update}
          updateMany={updateMany}
          tryHotkey={tryHotkey}
          regexRadialBound={!!regexRadial?.macro.hotkey}
          presetOptions={presetOptions}
          pluginHotkeys={pluginHotkeys}
          getPluginName={getPluginName}
          getPluginManifestIcon={getPluginManifestIcon}
        />
      </section>

      {/* Chat Macros */}
      <div className="settings-section-title mt-3">{m.settings_mac_chat_macros()}</div>
      <section>
        <div className="flex flex-col gap-2">
          {visibleChatCommands.map(({ cmd, i }) => {
            const updateCmd = (patch: Partial<typeof cmd>) => {
              const cmds = [...(settings.chatCommands ?? [])]
              cmds[i] = { ...cmds[i], ...patch }
              update('chatCommands', cmds)
            }
            return (
              <div key={i} className="flex flex-col gap-1.5 bg-black/15 rounded p-[5px]">
                <div className="flex gap-[6px] items-center">
                  <HotkeyRecorder
                    value={cmd.hotkey}
                    onChange={(hotkey) => {
                      if (!tryHotkey(hotkey, { kind: 'chat', index: i })) return
                      const scope = narrowScopeForCrossGameConflict(
                        settings,
                        hotkey,
                        { kind: 'chat', index: i },
                        currentGame,
                      )
                      updateCmd({ hotkey, scope })
                    }}
                  />
                  <CommandInput
                    value={cmd.command}
                    onChange={(command) => {
                      const scope = narrowScopeForCrossGameConflict(
                        settings,
                        cmd.hotkey,
                        { kind: 'chat', index: i },
                        currentGame,
                      )
                      updateCmd({ command, scope })
                    }}
                  />
                  <RemoveButton
                    onClick={() =>
                      update(
                        'chatCommands',
                        (settings.chatCommands ?? []).filter((_, j) => j !== i),
                      )
                    }
                  />
                </div>
                <div
                  onClick={() => updateCmd({ autoSubmit: cmd.autoSubmit === false })}
                  className="flex items-center gap-[10px] cursor-pointer select-none ml-0.5"
                >
                  <Toggle checked={cmd.autoSubmit !== false} onChange={(autoSubmit) => updateCmd({ autoSubmit })} />
                  <span className="text-[11px] text-text-dim">{m.settings_mac_submit_auto()}</span>
                </div>
              </div>
            )
          })}
          <button
            onClick={() => {
              const cmds = [...(settings.chatCommands ?? []), { hotkey: '', command: '', autoSubmit: true }]
              update('chatCommands', cmds)
            }}
            className="text-[11px] text-text-dim self-start px-3 py-1.5"
          >
            {m.settings_mac_add_command()}
          </button>
        </div>
      </section>
      {/* Scalpel Hotkeys */}
      <div className="settings-section-title mt-3">{m.settings_mac_scalpel_hotkeys()}</div>
      <section>
        <div className="flex flex-col gap-2">
          <FixedHotkeyRow
            value={settings.hotkey}
            label={m.settings_filter_hotkey()}
            onChange={(hotkey) => {
              if (!tryHotkey(hotkey, { kind: 'filter' })) return
              update('hotkey', hotkey)
            }}
          />
          <FixedHotkeyRow
            value={settings.priceCheckHotkey}
            label={m.settings_pc_hotkey()}
            onChange={(hotkey) => {
              if (!tryHotkey(hotkey, { kind: 'pricecheck' })) return
              update('priceCheckHotkey', hotkey)
            }}
          />
          {visibleAppMacros.map(({ macro, i }) => {
            const availableActions = APP_MACRO_DEFS.filter(
              (d) =>
                scopeAppliesTo(appMacroScope(d.id), currentGame) &&
                (d.id === 'useSavedRegex' || d.id === macro.action || !usedActions.has(d.id)),
            )
            const hasPresetDropdown = macro.action === 'useSavedRegex'
            const isRegexRadial = macro.action === REGEX_RADIAL_MACRO_ACTION
            const showNoPresetsHint = hasPresetDropdown && presetOptions.length === 0
            return (
              <div key={i} className="flex flex-col gap-[4px] bg-black/15 rounded p-[5px] min-w-0">
                <div className={`flex gap-[6px] items-center min-w-0 ${isRegexRadial ? 'flex-wrap' : ''}`}>
                  <HotkeyRecorder
                    value={macro.hotkey}
                    onChange={(hotkey) => {
                      if (!tryHotkey(hotkey, { kind: 'appmacro', index: i })) return
                      const scope = scopeForEdit(macro.action, hotkey, i)
                      const macros = [...(settings.appMacros ?? [])]
                      macros[i] = { ...macros[i], hotkey, scope }
                      update('appMacros', macros)
                    }}
                    className={
                      isRegexRadial
                        ? 'flex-[1_1_100px] min-w-0'
                        : hasPresetDropdown
                          ? 'flex-1 min-w-0'
                          : 'w-[200px] shrink-0'
                    }
                  />
                  <select
                    value={macro.action}
                    onChange={(e) => {
                      const scope = scopeForEdit(e.target.value, macro.hotkey, i)
                      const macros = [...(settings.appMacros ?? [])]
                      macros[i] = {
                        ...macros[i],
                        action: e.target.value,
                        presetId: undefined,
                        tag: undefined,
                        scope,
                      }
                      update('appMacros', macros)
                    }}
                    className={`text-[11px] min-w-0 rounded h-[34px] box-border ${isRegexRadial ? 'flex-auto' : 'flex-1'}`}
                    style={{ padding: '4px 24px 4px 8px' }}
                  >
                    {availableActions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  {hasPresetDropdown && (
                    <select
                      value={macro.presetId ?? ''}
                      onChange={(e) => {
                        const macros = [...(settings.appMacros ?? [])]
                        macros[i] = { ...macros[i], presetId: e.target.value || undefined, tag: undefined }
                        update('appMacros', macros)
                      }}
                      className="text-[11px] flex-1 min-w-0 rounded h-[34px] box-border"
                      style={{ padding: '4px 24px 4px 8px' }}
                    >
                      <option value="">
                        {presetOptions.length === 0
                          ? m.settings_mac_no_saved_regexes()
                          : m.settings_mac_select_saved_regex()}
                      </option>
                      {presetOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className={isRegexRadial ? 'flex flex-auto items-center gap-[6px] min-w-0' : 'contents'}>
                    {isRegexRadial && (
                      <select
                        aria-label={m.settings_regex_radial_show()}
                        value={settings.radialMenu?.regexMode ?? 'all'}
                        onChange={(e) =>
                          update('radialMenu', {
                            slices: [],
                            ...settings.radialMenu,
                            regexMode: e.target.value === 'favorites' ? 'favorites' : 'all',
                          })
                        }
                        className="text-[11px] flex-auto min-w-0 rounded h-[34px] box-border"
                        style={{ padding: '4px 24px 4px 8px' }}
                      >
                        <option value="all">{m.settings_regex_radial_all()}</option>
                        <option value="favorites">{m.settings_regex_radial_favorites()}</option>
                      </select>
                    )}
                    <RemoveButton
                      onClick={() =>
                        update(
                          'appMacros',
                          (settings.appMacros ?? []).filter((_, j) => j !== i),
                        )
                      }
                    />
                  </div>
                </div>
                {showNoPresetsHint && (
                  <div className="text-[10px] text-accent px-[2px]">{m.settings_mac_no_presets_hint()}</div>
                )}
                {isRegexRadial && (
                  <div className="text-[11px] text-text-dim px-[2px]">{m.settings_regex_radial_hint()}</div>
                )}
              </div>
            )
          })}
          <button
            onClick={() => {
              // useSavedRegex can be added multiple times; otherwise pick the first unused action
              // that applies to the current game
              const next =
                APP_MACRO_DEFS.find(
                  (d) =>
                    scopeAppliesTo(appMacroScope(d.id), currentGame) &&
                    (d.id === 'useSavedRegex' || !usedActions.has(d.id)),
                ) ?? APP_MACRO_DEFS.find((d) => d.id === 'useSavedRegex')
              if (next) update('appMacros', [...(settings.appMacros ?? []), { action: next.id, hotkey: '' }])
            }}
            className="text-[11px] text-text-dim self-start px-3 py-1.5"
          >
            {m.settings_mac_add_scalpel_hotkey()}
          </button>
        </div>
      </section>

      {/* Plugin Hotkeys: user-managed bindings to plugin-registered hotkey
       *  actions. Each row picks a plugin from the dropdown and records its
       *  key chord. The Scalpel Macros UI pattern (dropdown + remove + add
       *  button) keeps the surface consistent with the section above. */}
      {(visiblePluginMacros.length > 0 || availablePluginsForNewRow.length > 0) && (
        <>
          <div className="settings-section-title mt-3">{m.settings_mac_plugin_hotkeys()}</div>
          <section>
            <div className="flex flex-col gap-2">
              {visiblePluginMacros.map(({ macro, i }) => {
                const pluginId =
                  pluginHotkeys.find((p) => p.action === macro.action)?.pluginId ?? actionPluginId(macro.action)
                const usedElsewhere = new Set(
                  visiblePluginMacros.filter(({ i: j }) => j !== i).map(({ macro: m }) => m.action),
                )
                const optionsForThisRow = pluginHotkeys.filter(
                  (p) => p.action === macro.action || !usedElsewhere.has(p.action),
                )
                const orphan = !pluginHotkeys.some((p) => p.action === macro.action)
                return (
                  <div key={i} className="flex gap-[6px] items-center bg-black/15 rounded p-[5px] min-w-0">
                    <HotkeyRecorder
                      value={macro.hotkey}
                      onChange={(hotkey) => {
                        if (!tryHotkey(hotkey, { kind: 'appmacro', index: i })) return
                        const macros = [...(settings.appMacros ?? [])]
                        macros[i] = { ...macros[i], hotkey }
                        update('appMacros', macros)
                      }}
                      className="w-[200px] shrink-0"
                    />
                    <select
                      value={macro.action}
                      onChange={(e) => {
                        const macros = [...(settings.appMacros ?? [])]
                        macros[i] = { ...macros[i], action: e.target.value }
                        update('appMacros', macros)
                      }}
                      className="text-[11px] flex-1 min-w-0 rounded h-[34px] box-border"
                      style={{ padding: '4px 24px 4px 8px' }}
                    >
                      {orphan && (
                        <option value={macro.action}>
                          {m.settings_mac_plugin_not_loaded({ name: getPluginName(pluginId) })}
                        </option>
                      )}
                      {optionsForThisRow.map((p) => (
                        <option key={p.action} value={p.action}>
                          {pluginOptionLabel(p.pluginId, p.label)}
                        </option>
                      ))}
                    </select>
                    <RemoveButton
                      onClick={() =>
                        update(
                          'appMacros',
                          (settings.appMacros ?? []).filter((_, j) => j !== i),
                        )
                      }
                    />
                  </div>
                )
              })}
              {availablePluginsForNewRow.length > 0 && (
                <button
                  onClick={() => {
                    const next = availablePluginsForNewRow[0]
                    if (!next) return
                    update('appMacros', [...(settings.appMacros ?? []), { action: next.action, hotkey: '' }])
                  }}
                  className="text-[11px] text-text-dim self-start px-3 py-1.5"
                >
                  {m.settings_mac_add_plugin_hotkey()}
                </button>
              )}
            </div>
          </section>
        </>
      )}

      {/* Other Macros */}
      <div className="settings-section-title mt-3">{m.settings_mac_other_macros()}</div>
      <div className={settings.stashScrollEnabled ? 'grid grid-cols-2 gap-x-2 gap-y-[10px]' : ''}>
        <SettingToggleBox
          label={m.settings_mac_stash_scroll()}
          hint={m.settings_mac_stash_scroll_hint()}
          checked={settings.stashScrollEnabled ?? false}
          onChange={(val) => update('stashScrollEnabled', val)}
        />
        {settings.stashScrollEnabled && (
          <SettingSelectBox
            label={m.settings_mac_modifier_key()}
            value={settings.stashScrollModifier ?? 'Ctrl'}
            options={STASH_SCROLL_MODIFIER_OPTIONS}
            onChange={(v) => update('stashScrollModifier', v)}
          />
        )}
      </div>
      {(settings.platform === 'win32' || settings.platform === 'linux') && (
        <div className="mt-[10px]">
          <div className={settings.wheelClickEnabled ? 'grid grid-cols-2 gap-x-2 gap-y-[10px]' : ''}>
            <SettingToggleBox
              label={m.settings_mac_wheel_click()}
              hint={m.settings_mac_wheel_click_hint()}
              checked={settings.wheelClickEnabled ?? false}
              onChange={(val) => update('wheelClickEnabled', val)}
            />
            {settings.wheelClickEnabled && (
              <>
                <SettingSelectBox
                  label={m.settings_mac_wheel_click_toggle_key()}
                  value={settings.wheelClickToggleKey ?? 'CapsLock'}
                  options={wheelClickToggleOptions()}
                  onChange={(v) => update('wheelClickToggleKey', v)}
                />
                <SettingSelectBox
                  label={m.settings_mac_wheel_click_button()}
                  value={settings.wheelClickButton ?? 'split'}
                  options={wheelClickButtonOptions()}
                  onChange={(v) => update('wheelClickButton', v)}
                />
              </>
            )}
          </div>
          {settings.wheelClickEnabled && settings.wheelClickToggleKey === 'Hotkey' && (
            <div className="mt-[10px]">
              <FixedHotkeyRow
                value={settings.wheelClickHotkey ?? ''}
                label={m.settings_mac_wheel_click()}
                onChange={(v) => update('wheelClickHotkey', v)}
              />
            </div>
          )}
        </div>
      )}
    </>
  )
}
