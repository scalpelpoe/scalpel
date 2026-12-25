import { useEffect, useRef, useState } from 'react'
import { Save, Plus, FSevenKey } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { DismissibleTip } from '../../shared/DismissibleTip'
import { poeRegexMaxLength } from './regex-engine'
import {
  loadStorage,
  useRegexKey,
  ensureLegacyRegexKeysMigrated,
  usePersistedBool,
  usePersistedStorage,
  usePersistedString,
} from './mapmods-helpers'
import poereIconTight from '../../assets/other/poere-logo-tight.svg'
import { POE_RE_URL, POE2_RE_URL } from '@shared/endpoints'
import { FilterChip } from '../../components/primitives/FilterChip'
import { SavedPresetsGrid } from './SavedPresetsGrid'
import { duplicatePreset } from './duplicate-preset'
import { InfoChip } from '../../shared/InfoChip'
import { MapsGenerator } from './MapsGenerator'
import { CustomGenerator } from './CustomGenerator'
import { FlaskGenerator } from './FlaskGenerator'
import { ItemsGenerator } from './ItemsGenerator'
import { BeastsGenerator } from './BeastsGenerator'
import { WaystonesGenerator } from './WaystonesGenerator'
import { VendorGenerator } from './VendorGenerator'
import { VendorPoe1Generator } from './VendorPoe1Generator'
import { TabletGenerator } from './TabletGenerator'
import { RelicGenerator } from './RelicGenerator'
import { usePoeVersion } from '../../shared/poe-version-context'
import { useCurrentLocale } from '../../shared/locale'
import type { RegexLanguage } from '@shared/data/regex/regex-language'
import { HotkeyField } from '../../components/primitives/HotkeyField'
import { PresetColorPicker } from './PresetColorPicker'
import type { GeneratorHandle, GeneratorKey } from './generator-types'
import type { AppSettings, RegexPreset, RegexPresetTag, RuntimeSettings } from '@shared/types'
import type { HotkeySlot } from '../../components/primitives/hotkey-collisions'

interface Props {
  /** Default for Save & Bind until the player opens or closes it. Undefined while the panel height is unknown. */
  initialSaveOpen?: boolean
  settings: RuntimeSettings
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
  tryHotkey: (hotkey: string, slot: HotkeySlot) => boolean
}

/** Registered regex generators. Adding a new one (e.g. vendor regex) is:
 *    1. Create a component matching the `GeneratorHandle` / `GeneratorProps` shape
 *    2. Add an entry to the per-version list it should appear in
 *    3. Add a case in the component-switch below (see `renderActiveGenerator`)
 *    4. Mirror the new entry into `GENERATOR_ORDER` in
 *       `../../regex-remote/RegexRemote.tsx` (the remote pad keeps its own copy
 *       of these lists to avoid bundling this component tree; it silently omits
 *       any generator missing from that copy)
 *  The registry drives the tab strip, localStorage key, and preset scoping.
 *  Generator availability is per-game: PoE1 uses Maps + Vendor + Flasks + Custom;
 *  PoE2 uses Waystones + Tablet + Vendor + Relic + Custom. */
const GENERATORS_POE1 = [
  { key: 'maps', label: () => m.regex_tab_maps() },
  { key: 'vendor', label: () => m.regex_tab_vendor() },
  { key: 'flasks', label: () => m.regex_tab_flasks() },
  { key: 'items', label: () => m.regex_tab_items() },
  { key: 'beasts', label: () => m.regex_tab_beasts() },
  { key: 'custom', label: () => m.regex_tab_custom() },
] as const

const GENERATORS_POE2 = [
  { key: 'waystones', label: () => m.regex_tab_waystones() },
  { key: 'tablet', label: () => m.regex_tab_tablet() },
  { key: 'vendor', label: () => m.regex_tab_vendor() },
  { key: 'relic', label: () => m.regex_tab_relic() },
  { key: 'custom', label: () => m.regex_tab_custom() },
] as const

export function RegexGenerator({ settings, update, tryHotkey, initialSaveOpen }: Props): JSX.Element {
  // Move legacy unsuffixed regex-tool keys into the poe1: namespace before any
  // child component reads from localStorage. Idempotent + module-flagged.
  ensureLegacyRegexKeysMigrated()
  const key = useRegexKey()
  const poeVersion = usePoeVersion()
  const appLocale = useCurrentLocale()
  const [regexLangOverride, setRegexLangOverride] = usePersistedString<string>(key('regex-lang'), '')
  const regexLang: RegexLanguage =
    poeVersion === 2
      ? regexLangOverride === 'en' || regexLangOverride === 'tr'
        ? regexLangOverride
        : appLocale === 'tr'
          ? 'tr'
          : 'en'
      : 'en'
  const maxLength = poeRegexMaxLength(poeVersion)
  const GENERATORS = poeVersion === 2 ? GENERATORS_POE2 : GENERATORS_POE1
  const defaultGenerator = GENERATORS[0].key as GeneratorKey

  const [generator, _setGenerator] = useState<GeneratorKey>(() =>
    loadStorage(key('generator'), defaultGenerator, (s) =>
      GENERATORS.some((g) => g.key === s) ? (s as GeneratorKey) : defaultGenerator,
    ),
  )

  const [presetName, setPresetName] = useState('')
  const [presets, setPresets] = useState<RegexPreset[]>([])
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  // A short panel starts on the filters. The first known default is kept so resizing
  // the panel doesn't fold it. Only a real choice is stored, never the default.
  const [defaultSaveOpen, setDefaultSaveOpen] = useState(initialSaveOpen)
  if (defaultSaveOpen === undefined && initialSaveOpen !== undefined) setDefaultSaveOpen(initialSaveOpen)
  const [saveChoice, setSaveOpen] = usePersistedStorage<boolean | null>(
    key('saveOpen'),
    () => loadStorage<boolean | null>(key('saveOpen'), null),
    String,
  )
  const saveOpen = saveChoice ?? defaultSaveOpen ?? true
  const [loadOpen, setLoadOpen] = usePersistedBool(key('loadOpen'), false)
  /** Active save target. When set, Save updates this preset id instead of dedup-or-creating;
   *  null means "create new". Saves keep it set so further edits keep updating. */
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null)

  // Active generator pushes its current regex and auto-tags up here.
  const [regex, setRegex] = useState('')
  const [autoTags, setAutoTags] = useState<RegexPresetTag[] | null>(null)

  const [presetColor, setPresetColor] = useState<string | undefined>(undefined)

  // Save-panel context (name/color/which preset is being edited) stashed per
  // generator so switching tabs and back doesn't forget what you were editing.
  // Session-scoped: the generator's own selections already persist to localStorage.
  const savedEditByGenerator = useRef<
    Record<string, { editingPresetId: string | null; name: string; color: string | undefined }>
  >({})

  const deriveName = (): string =>
    (autoTags ?? [])
      .map((t) => t.text)
      .join(' ')
      .trim()

  // Fallback for presets with no descriptive tags (e.g. the Custom generator):
  // give them a stable "Custom Regex N" name so they are never saved nameless.
  const nextCustomName = (): string => {
    const names = new Set(presets.map((p) => p.name))
    let n = 1
    while (names.has(`Custom Regex ${n}`)) n++
    return `Custom Regex ${n}`
  }

  const mapsRef = useRef<GeneratorHandle>(null)
  const flasksRef = useRef<GeneratorHandle>(null)
  const itemsRef = useRef<GeneratorHandle>(null)
  const beastsRef = useRef<GeneratorHandle>(null)
  const customRef = useRef<GeneratorHandle>(null)
  const waystonesRef = useRef<GeneratorHandle>(null)
  const tabletRef = useRef<GeneratorHandle>(null)
  const vendorRef = useRef<GeneratorHandle>(null)
  const relicRef = useRef<GeneratorHandle>(null)
  const refForGenerator = (g: GeneratorKey): React.RefObject<GeneratorHandle> => {
    switch (g) {
      case 'maps':
        return mapsRef
      case 'flasks':
        return flasksRef
      case 'items':
        return itemsRef
      case 'beasts':
        return beastsRef
      case 'waystones':
        return waystonesRef
      case 'tablet':
        return tabletRef
      case 'vendor':
        return vendorRef
      case 'relic':
        return relicRef
      case 'custom':
        return customRef
    }
  }
  const activeHandleRef = refForGenerator(generator)

  const setGenerator = (g: GeneratorKey): void => {
    // Stash the current generator's save-panel context, restore the target's, so
    // switching tabs preserves the name/color/preset you were editing per tab.
    savedEditByGenerator.current[generator] = { editingPresetId, name: presetName, color: presetColor }
    const restored = savedEditByGenerator.current[g]
    setPresetName(restored?.name ?? '')
    setPresetColor(restored?.color)
    setEditingPresetId(restored?.editingPresetId ?? null)
    pendingIdRef.current = null
    localStorage.setItem(key('generator'), g)
    _setGenerator(g)
  }

  useEffect(() => {
    window.api.getRegexPresets().then((loaded) => {
      setPresets(loaded)
      // Auto-open Load (and close Save) when the generator already has presets, so
      // returning users land on their saved set; one panel open at a time.
      if (loaded.some((p) => (p.generator ?? 'maps') === generator)) {
        setLoadOpen(true)
        setSaveOpen(false)
      }
    })
  }, [])

  // Keep presets fresh when another window (Settings > Macros) adds, renames,
  // recolors, or deletes one. Self-originated saves update state directly.
  useEffect(() => {
    return window.api.onRegexPresetsChanged(() => {
      void window.api.getRegexPresets().then(setPresets)
    })
  }, [])

  useEffect(() => {
    window.api.reportRegex(regex)
  }, [regex])

  const isOverLimit = regex.length > maxLength

  const editingPreset = presets.find((preset) => preset.id === editingPresetId)
  const copyRequest = useRef(0)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    setCopyStatus('idle')
    return () => {
      copyRequest.current++
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
    }
  }, [regex])

  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Keep an open preset in sync with live edits. Once a preset is loaded
  // (editingPresetId set), toggling mods updates `regex` but does not persist on its
  // own; this writes the change back. Guards: only already-saved presets; never
  // overwrite to empty; skip when already in sync so loading a preset does not
  // re-save it and the post-save setPresets does not loop. Debounced because the
  // Custom generator's regex is a per-keystroke text input.
  useEffect(() => {
    if (editingPresetId == null || !regex) return
    const stored = presets.find((p) => p.id === editingPresetId)
    if (stored && stored.regex === regex) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(() => {
      void upsertPreset()
    }, 400)
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  }, [regex, editingPresetId, presets])

  const copyRegex = async (): Promise<void> => {
    if (!regex) return
    const request = ++copyRequest.current
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
    setCopyStatus('idle')
    try {
      await navigator.clipboard.writeText(regex)
      if (request !== copyRequest.current) return
      setCopyStatus('copied')
      copiedTimer.current = setTimeout(() => setCopyStatus('idle'), 1500)
    } catch {
      if (request === copyRequest.current) setCopyStatus('failed')
    }
  }

  const findMatchingPreset = (): RegexPreset | undefined =>
    presets.find((p) => (p.generator ?? 'maps') === generator && activeHandleRef.current?.matchesPreset(p) === true)

  // Bridges the sync gap between two upserts fired in the same tick (e.g. name
  // blur + color pick) so they reuse one id instead of forking two presets;
  // editingPresetId state isn't visible yet to the second synchronous caller.
  const pendingIdRef = useRef<string | null>(null)

  const upsertPreset = async (over?: Partial<RegexPreset>): Promise<string> => {
    const payload = activeHandleRef.current?.getPresetPayload() ?? {}
    const id = editingPresetId ?? pendingIdRef.current ?? findMatchingPreset()?.id ?? crypto.randomUUID()
    pendingIdRef.current = id
    const existing = presets.find((p) => p.id === id)
    const preset: RegexPreset = {
      id,
      name: presetName.trim() || deriveName() || nextCustomName(),
      color: presetColor,
      favorite: existing?.favorite,
      generator,
      // Auto-tags are no longer shown, but some generators (e.g. Maps) still
      // match-by-tag for save-as-update dedup, so persist them. Fall back to the
      // existing preset's tags for generators that emit none (e.g. Custom).
      tags: autoTags ?? existing?.tags,
      avoid: [],
      want: [],
      wantMode: 'any',
      qualifiers: {},
      nightmare: false,
      regex,
      ...payload,
      ...over,
    }
    const updated = await window.api.saveRegexPreset(preset)
    setPresets(updated)
    // A name blur can finish after Start New or a switch to a different preset.
    if (pendingIdRef.current === id) {
      setEditingPresetId(id)
      pendingIdRef.current = null
    }
    return id
  }

  // Hotkey bind logic
  const macros = settings.appMacros ?? []
  const macroIndex = editingPresetId
    ? macros.findIndex((m) => m.action === 'useSavedRegex' && m.presetId === editingPresetId)
    : -1
  const boundHotkey = macroIndex >= 0 ? macros[macroIndex].hotkey : ''

  const bindHotkey = async (hotkey: string): Promise<void> => {
    const slotIndex = macroIndex >= 0 ? macroIndex : macros.length
    if (!tryHotkey(hotkey, { kind: 'appmacro', index: slotIndex })) return
    const id = editingPresetId ?? (await upsertPreset())
    const next = [...macros]
    if (macroIndex >= 0) next[macroIndex] = { ...next[macroIndex], hotkey, presetId: id }
    else next.push({ action: 'useSavedRegex', hotkey, presetId: id })
    update('appMacros', next)
  }

  const unbindHotkey = (): void => {
    if (macroIndex < 0) return
    update(
      'appMacros',
      macros.filter((_, i) => i !== macroIndex),
    )
  }

  const loadPreset = (preset: RegexPreset): void => {
    setPresetName(preset.name ?? '')
    setPresetColor(preset.color)
    pendingIdRef.current = null
    setEditingPresetId(preset.id)
    const targetGenerator = (preset.generator ?? defaultGenerator) as GeneratorKey
    if (targetGenerator !== generator) _setGenerator(targetGenerator)
    // Let the target generator mount before hydrating via its ref.
    requestAnimationFrame(() => {
      refForGenerator(targetGenerator).current?.applyPreset(preset)
    })
  }

  // Save the copy, then load it: once it is the editing preset, tweaks auto-save
  // into the copy. Left unloaded, its state would match the original's and the
  // next save would dedup onto the original instead.
  const duplicate = async (preset: RegexPreset): Promise<void> => {
    const copy = duplicatePreset(preset, presets)
    setPresets(await window.api.saveRegexPreset(copy))
    loadPreset(copy)
  }

  const toggleFavorite = async (preset: RegexPreset): Promise<void> => {
    setPresets(await window.api.saveRegexPreset({ ...preset, favorite: !preset.favorite }))
  }

  const deletePreset = async (id: string): Promise<void> => {
    const updated = await window.api.deleteRegexPreset(id)
    setPresets(updated)
    if (id === editingPresetId) setEditingPresetId(null)
    // Drop any hotkey bound to this preset so it doesn't linger as an orphaned
    // global shortcut that collides on rebind and fires nothing.
    const macros = settings.appMacros ?? []
    if (macros.some((m) => m.action === 'useSavedRegex' && m.presetId === id)) {
      update(
        'appMacros',
        macros.filter((m) => !(m.action === 'useSavedRegex' && m.presetId === id)),
      )
    }
  }

  const clearAll = (): void => {
    activeHandleRef.current?.applyPreset({
      id: '',
      generator,
      tags: [],
      avoid: [],
      want: [],
      wantMode: 'any',
      qualifiers: {},
      nightmare: false,
      customRegex: '',
      regex: '',
    })
    setPresetName('')
    setPresetColor(undefined)
    setEditingPresetId(null)
    pendingIdRef.current = null
  }

  // Load is disabled when the active generator has no saved presets to show.
  const loadable = presets.some((p) => (p.generator ?? 'maps') === generator)

  // One-open-at-a-time across the chip row. Opening Save/Load closes the other and
  // tells the active generator to collapse its own panels (search/tier/trade).
  const openSave = (): void => {
    const next = !saveOpen
    setSaveOpen(next)
    if (next) {
      setLoadOpen(false)
      activeHandleRef.current?.closePanels?.()
    }
  }
  const openLoad = (): void => {
    const next = !loadOpen
    setLoadOpen(next)
    if (next) {
      setSaveOpen(false)
      activeHandleRef.current?.closePanels?.()
    }
  }
  // Passed to generators: when they open one of their panels, collapse Save/Load.
  const closeSharedPanels = (): void => {
    setSaveOpen(false)
    setLoadOpen(false)
  }

  // If the active generator becomes unloadable while Load is open, fall back to Save.
  useEffect(() => {
    if (!loadable && loadOpen) {
      setLoadOpen(false)
      setSaveOpen(true)
    }
  }, [loadable, loadOpen])

  // ---- Shared chrome rendered as render-props slots the active generator composes. --
  const sharedSaveChip = (
    <FilterChip
      label={
        <>
          <FSevenKey size={12} theme="outline" fill="currentColor" /> {m.regex_save_and_bind()}
        </>
      }
      active={saveOpen}
      solidInactive
      onClick={openSave}
    />
  )
  const sharedLoadChip = (
    <FilterChip
      label={
        <>
          <Save size={12} theme="outline" fill="currentColor" /> {m.regex_load()}
        </>
      }
      active={loadOpen}
      solidInactive
      disabled={!loadable}
      onClick={openLoad}
    />
  )
  // Rendered as a FilterChip (always-inactive + solidInactive) so it is exactly the
  // same element/box-model as the Search/Save/Load chips it sits beside -- a bespoke
  // <button> picks up the global button line-height and renders a hair shorter.
  const sharedNewChip = (
    <FilterChip
      label={
        <>
          <Plus size={12} theme="outline" fill="currentColor" /> {m.regex_start_new()}
        </>
      }
      solidInactive
      onClick={clearAll}
    />
  )

  const sharedSavePanel = (
    <div
      className="overflow-hidden transition-all duration-150"
      style={{
        maxHeight: saveOpen ? '32em' : 0,
        marginTop: saveOpen ? 8 : 0,
        opacity: saveOpen ? 1 : 0,
        visibility: saveOpen ? 'visible' : 'hidden',
      }}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-[9px] text-text-dim font-semibold uppercase tracking-wider">
            {m.regex_saved_name_label()}
          </span>
          {!editingPreset && <span className="text-[10px] text-text-dim">{m.regex_save_help()}</span>}
        </div>
        {/* Name + color row */}
        <div className="flex gap-2 items-center">
          <input
            type="text"
            aria-label={m.regex_saved_name_label()}
            placeholder={m.regex_saved_name_placeholder()}
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            className="flex-1 min-w-0 text-[13px] bg-black/30 rounded px-3 py-[6px] text-text outline-none"
            style={{ border: '1px solid rgba(0,0,0,0.3)' }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = 'rgba(0,0,0,0.5)'
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = 'rgba(0,0,0,0.3)'
              if (regex || presetName.trim()) void upsertPreset()
            }}
          />
          <PresetColorPicker
            value={presetColor}
            onChange={(c) => {
              setPresetColor(c)
              if (editingPresetId || regex) void upsertPreset({ color: c })
            }}
          />
        </div>

        {/* Hotkey bind row - reuses the settings HotkeyField (built-in clear). */}
        <HotkeyField
          value={boundHotkey}
          onChange={(h) => void (h ? bindHotkey(h) : unbindHotkey())}
          placeholder={m.regex_hotkey_placeholder()}
        />

        <DismissibleTip id="regex-tool.macro-tag">{m.regex_save_tip()}</DismissibleTip>
      </div>
    </div>
  )
  const sharedSavedPresets = loadOpen ? (
    <SavedPresetsGrid
      presets={presets}
      generator={generator}
      loadPreset={loadPreset}
      deletePreset={deletePreset}
      duplicatePreset={(preset) => void duplicate(preset)}
      toggleFavorite={(preset) => void toggleFavorite(preset)}
      boundHotkeyFor={(preset) =>
        (settings.appMacros ?? []).find((m) => m.action === 'useSavedRegex' && m.presetId === preset.id)?.hotkey
      }
    />
  ) : null

  const sharedProps = {
    onRegexChange: setRegex,
    onAutoTagsChange: setAutoTags,
    sharedSaveChip,
    sharedLoadChip,
    sharedNewChip,
    sharedSavePanel,
    sharedSavedPresets,
    onPanelOpen: closeSharedPanels,
    regexLang,
  }

  // Extension point: add a case here to render a new generator. Each generator owns its
  // state + regex/auto-tag computation; this container just gives it the shared chrome
  // slots and a forwardRef for preset save/load coordination.
  const renderActiveGenerator = (): JSX.Element => {
    switch (generator) {
      case 'maps':
        return <MapsGenerator ref={mapsRef} {...sharedProps} />
      case 'flasks':
        return <FlaskGenerator ref={flasksRef} {...sharedProps} />
      case 'items':
        return <ItemsGenerator ref={itemsRef} {...sharedProps} />
      case 'beasts':
        return <BeastsGenerator ref={beastsRef} {...sharedProps} />
      case 'waystones':
        return <WaystonesGenerator ref={waystonesRef} {...sharedProps} />
      case 'tablet':
        return <TabletGenerator ref={tabletRef} {...sharedProps} />
      case 'vendor':
        return poeVersion === 2 ? (
          <VendorGenerator ref={vendorRef} {...sharedProps} />
        ) : (
          <VendorPoe1Generator ref={vendorRef} {...sharedProps} />
        )
      case 'relic':
        return <RelicGenerator ref={relicRef} {...sharedProps} />
      case 'custom':
        return <CustomGenerator ref={customRef} {...sharedProps} />
    }
  }

  return (
    <div className="regex-workspace flex flex-col flex-1 min-h-0 relative">
      {/* Regex output bar */}
      <div className="px-3 py-2 bg-bg-card border-b border-border">
        <div className="setting-box">
          {generator === 'custom' ? (
            <input
              type="text"
              aria-label={m.regex_custom_placeholder()}
              value={regex}
              onChange={(e) => {
                setRegex(e.target.value)
                activeHandleRef.current?.setRegexText?.(e.target.value)
              }}
              placeholder={m.regex_custom_placeholder()}
              spellCheck={false}
              className="value flex-1 min-w-0 bg-transparent border-none outline-none font-mono placeholder:text-text-dim"
              style={{ color: isOverLimit ? '#ef5350' : undefined }}
            />
          ) : (
            <span className="value select-all" style={{ color: isOverLimit ? '#ef5350' : undefined }}>
              {regex || <span className="dim">{m.regex_empty_prompt()}</span>}
            </span>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation()
              void copyRegex()
            }}
            disabled={!regex}
            className="primary disabled:opacity-30 disabled:cursor-default"
          >
            <span aria-live="polite">{copyStatus === 'copied' ? m.regex_copied() : m.regex_copy()}</span>
          </button>
        </div>
        {copyStatus === 'failed' && (
          <div role="alert" className="text-[13px] text-text mt-1">
            {m.regex_copy_failed()}
          </div>
        )}
        {/* Autosave skips an empty regex, so don't claim a target then. */}
        {editingPreset && regex && (
          <div role="status" title={editingPreset.name} className="mt-1 text-[10px] text-text-dim truncate">
            {m.regex_editing()} <span className="text-accent">{editingPreset.name ?? presetName}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1 mt-1">
          <div className="flex justify-start items-stretch gap-1">
            <InfoChip size="sm">
              <span role="status" className="text-text text-[12px]">
                {isOverLimit ? m.regex_over_limit() : regex ? m.regex_status_active() : m.regex_status_empty()}
              </span>
            </InfoChip>
            {poeVersion === 2 && (
              <InfoChip size="sm" className="!px-[6px]">
                <button
                  type="button"
                  onClick={() => setRegexLangOverride(regexLang === 'tr' ? 'en' : 'tr')}
                  title={m.regex_lang_toggle_title()}
                  className="text-[9px] font-bold uppercase tracking-wider border-none bg-transparent cursor-pointer p-0 text-accent"
                >
                  {regexLang.toUpperCase()}
                </button>
              </InfoChip>
            )}
          </div>
          <div className="flex justify-center">
            <InfoChip size="sm">
              {(() => {
                const url = poeVersion === 2 ? POE2_RE_URL : POE_RE_URL
                const label = poeVersion === 2 ? m.regex_powered_by_poe2() : m.regex_powered_by_poe()
                return (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault()
                      window.api.openExternal(url)
                    }}
                    className="flex items-center gap-1 no-underline"
                  >
                    <img
                      src={poereIconTight}
                      alt=""
                      className="w-[14px] h-[14px]"
                      style={{ marginTop: 1, marginLeft: -2 }}
                    />
                    <span className="text-text-dim">{label}</span>
                  </a>
                )
              })()}
            </InfoChip>
          </div>
          <div className="flex justify-end">
            <InfoChip color={isOverLimit ? '#ef5350' : undefined}>
              {regex.length} / {maxLength}
            </InfoChip>
          </div>
        </div>
      </div>

      {/* Generator tabs */}
      <div className="flex flex-wrap gap-px border-b border-border bg-bg-card">
        {GENERATORS.map((g) => {
          return (
            <button
              key={g.key}
              aria-pressed={generator === g.key}
              onClick={() => setGenerator(g.key)}
              className="grow text-[11px] py-[6px] border-none cursor-pointer font-semibold rounded-none"
              style={{
                background: generator === g.key ? 'var(--accent)' : 'rgba(255,255,255,0.05)',
                color: generator === g.key ? 'var(--bg-solid)' : 'var(--text)',
              }}
              onMouseEnter={(e) => {
                if (generator !== g.key) e.currentTarget.style.background = 'rgba(255,255,255,0.08)'
              }}
              onMouseLeave={(e) => {
                if (generator !== g.key) e.currentTarget.style.background = 'rgba(255,255,255,0.05)'
              }}
            >
              {g.label()}
            </button>
          )
        })}
      </div>

      {renderActiveGenerator()}
    </div>
  )
}
