import type { MacroScope } from '../macro-scope'
import type { ThemePalette } from '../theme/palette'
import type { AppLocale, TradePriceOption, AdaptiveMode, AffixesPrechecked, ModHighlight, TimelessSearch } from './core'
import type { CheatSheetsSettings, OverlayAnchor } from './overlay'
import type { RegexPreset } from './regex'
import type { PoeProfile } from './profiles'
import type { HideableTabKey } from './items'
import type { GameVariant } from './game-variant'
import type { RadialMenuSettings } from './radial'
import type { StreamSettings } from './stream'

export interface LegacyAppSettings {
  filterPathPoe1?: string
  filterPathPoe2?: string
  filterDirPoe1?: string
  filterDirPoe2?: string
  leaguePoe1?: string
  leaguePoe2?: string
  tradePriceOptionPoe1?: TradePriceOption
  tradePriceOptionPoe2?: TradePriceOption
  cheatSheetsPoe1?: CheatSheetsSettings
  cheatSheetsPoe2?: CheatSheetsSettings
  regexPresetsPoe1?: RegexPreset[]
  regexPresetsPoe2?: RegexPreset[]
  filterPath?: string
  filterDir?: string
}

export interface AppSettings {
  leaguesPoe1: string[]
  leaguesPoe2: string[]
  leaguesFetchedAt?: number
  hotkey: string
  priceCheckHotkey: string
  overlayOpacity: number
  /** Original frame scale, including automatic high-resolution defaults. */
  overlayScale: number
  /** Content zoom. A missing or reset override follows the fitted frame scale.
   *  Ignored, but kept, while overlayResizable is off. */
  overlayZoom?: number | null
  /** Panel width and maximum height before zoom. Omit either axis to fit it automatically. */
  overlaySize?: { width?: number; height?: number }
  /** Shows the drag handles on the panel edges and allows content zoom. Off by default. */
  overlayResizable?: boolean
  /** Marks the spot in the game where the price checked item was scanned. On unless false. */
  priceCheckMarker?: boolean
  /** Accessibility: multiplies every CSS font-size/line-height (see postcss.config.js). */
  fontScale?: number
  /** How much further in to dock in PoE2, per side, in pixels on a 1440p screen. The controller
   *  UI's stash and inventory are wider than the keyboard UI's, and nothing tells us which is showing. */
  poe2DockInset?: { left?: number; right?: number }
  openSide: 'both' | 'right' | 'left'
  closeOnClickOutside: boolean
  useCurrentZoneAreaLevel: boolean
  reloadOnSave: boolean
  updateChannel: 'stable' | 'beta' | 'experimental'
  tradeStatus: 'securable' | 'online' | 'available' | 'any'
  tradeCollapseListings?: boolean
  previewVolume?: number
  tradeDefaultListedTime?:
    | ''
    | '1hour'
    | '3hours'
    | '12hours'
    | '1day'
    | '3days'
    | '1week'
    | '2weeks'
    | '1month'
    | '2months'
  tradeResultsView?: 'default' | 'open-all' | 'shrinkydink'
  priceCheckDefaultPercent: number
  tradeAffixesPrechecked: AffixesPrechecked
  tradePoe2CraftingReadyDefault?: boolean
  /** Show Bonded rune bonuses (Shaman only) in expanded PoE2 trade listings. Default off. */
  tradeShowBondedMods?: boolean
  /** Show the -10% / Exact / +10% group under the stat list. Off, Exact is a chip-row chip. */
  tradeShowNudger?: boolean
  /** Label each section (Defences, Pseudos, ...) of the price-check stat list. Default on. */
  tradeShowSearchLabels?: boolean
  /** Which mods expanded trade listings highlight. Default 'none'. */
  tradeModHighlight?: ModHighlight
  /** Which Timeless Jewel chip a price check opens on. Default 'seed'. */
  tradeTimelessSearch?: TimelessSearch
  tradeKeepUncheckedVisible?: boolean
  /** Accessibility: render unchecked price-check rows at full opacity. */
  tradeNoFadeUnchecked?: boolean
  /** Skip the initial search when opening Price Check. */
  tradeNeverAutoSearch?: boolean
  /** Run a changed search on entering Search Again. Defaults to on. */
  tradeSearchOnHover?: boolean
  /** Talk to the Scalpel Trade browser extension over a loopback link. */
  tradeLinkEnabled: boolean
  /** The Firefox installs the user allowed: `moz-extension://` origins, one random id per install. */
  tradeLinkFirefoxOrigins: string[]
  /** Take the new live-search results the extension reports. */
  liveNotifyEnabled: boolean
  liveNotifySound: boolean
  /** 0 to 100. Read it through clampLiveVolume. */
  liveNotifyVolume: number
  /** Where the user put the live notification cards. Absent = the default place. */
  liveNotifyAnchor?: OverlayAnchor
  chatCommands: Array<{ hotkey: string; command: string; autoSubmit?: boolean; scope?: MacroScope }>
  appMacros: Array<{ action: string; hotkey: string; tag?: string; presetId?: string; scope?: MacroScope }>
  stashScrollEnabled: boolean
  stashScrollModifier?: 'Ctrl' | 'Shift' | 'Alt'
  wheelClickEnabled?: boolean
  wheelClickToggleKey?: 'CapsLock' | 'ScrollLock' | 'Hotkey'
  /** Accelerator used when wheelClickToggleKey is 'Hotkey'. */
  wheelClickHotkey?: string
  wheelClickButton?: 'left' | 'right' | 'split'
  poeVersion: GameVariant
  regexPresetsPoe1: RegexPreset[]
  regexPresetsPoe2: RegexPreset[]
  hiddenTabs?: HideableTabKey[]
  hiddenPluginTabIds?: string[]
  developerMode?: boolean
  pluginRegistryUrl?: string
  /** When true, opted-in: outdated registry plugins update silently in the
   *  background (curated registry only). Default false. */
  pluginAutoUpdate: boolean
  themeId: string
  customThemePalette: ThemePalette | null
  locale: AppLocale
  adaptiveDefaultsMode: AdaptiveMode
  activeProfileId: string
  lastProfileIdPoe1: string
  lastProfileIdPoe2: string
  startInTray: boolean
  /** Windows only, read once at launch. Works around GPU drivers that paint the
   *  transparent overlay opaque black over the game (#49). */
  disableGpuRasterization?: boolean
  appWindowPosition?: { x: number; y: number }
  /** Per-plugin overlay window geometry, keyed by plugin id. Written when the
   *  user moves or resizes a plugin's overlay window, read back when the plugin
   *  registers it. An absent entry means "use the plugin's declared default
   *  anchor". Top-level rather than profile-backed: window geometry is a
   *  per-machine preference, not part of a filter profile. */
  pluginOverlayAnchors?: Record<string, OverlayAnchor>
  /** Regex Remote pad geometry, keyed `poe<version>:<generator>`. Top-level like
   *  plugin overlay geometry: a per-machine preference. Absent = slot default. */
  regexRemoteAnchors?: Record<string, OverlayAnchor>
  /** Radial menu ring config. Top-level (not profile-backed): the ring is a
   *  per-machine input preference, like plugin overlay geometry. */
  radialMenu?: RadialMenuSettings
  /** Scalpel Stream (PoE2 streamer gear overlay). Per-machine, not profile-backed. */
  stream?: StreamSettings
  onboardingCompleted: boolean
  onboardingStep?: string
  onboardingSelectedGames?: { poe1: boolean; poe2: boolean }
  onboardingImportedOnline?: { poe1: string | null; poe2: string | null }
  currencyLabelsAsText: boolean
}

// Spelled out instead of `NodeJS.Platform`: the plugin-sdk build compiles
// this file with `types: []` (no Node ambients in scope), so the namespace
// reference would fail to resolve there. Members mirror Node's Platform type.
export type NodePlatform =
  | 'aix'
  | 'android'
  | 'darwin'
  | 'freebsd'
  | 'haiku'
  | 'linux'
  | 'openbsd'
  | 'sunos'
  | 'win32'
  | 'cygwin'
  | 'netbsd'

export interface RuntimeSettings extends AppSettings {
  activeProfile: PoeProfile | null
  platform: NodePlatform
}
