import type { Game } from '../site/location'
import type { ChangeHub, KeyValueStore } from '../storage/kv'
import { createPersistedStore, type PersistedBase } from '../storage/persist'
import type { SellerSort } from '../listings/sellers'
import { KEYS } from '../storage/schema'
import { DEFAULT_THEME, THEME_CHOICES, type ThemeChoice } from './theme'

export const FONT_SCALE_MIN = 0.75
export const FONT_SCALE_MAX = 2
export const FONT_SCALE_PRESETS = [1, 1.1, 1.25, 1.5] as const
export const DEFAULT_FONT_SCALE = 1

export interface Settings {
  enhancers: {
    equivalentPricing: boolean
    highlightStats: boolean
    regroupSimilars: boolean
    maxSockets: boolean
    pinnable: boolean
    tierBadges: boolean
    itemLinks: boolean
    magebloodLegacies: boolean
    /** + and - on the mods of a listing, to change the search. */
    addMods: boolean
    oneLine: boolean
  }
  /** Puts a `~` (the site's fuzzy search) in front of what you type in the stat filter box. */
  fuzzyStats: boolean
  /** The stat filter box lists only what the selected item can have. */
  itemMods: boolean
  /** Typing `t` in a mod's min or max box opens its tiers. */
  tierEntry: boolean
  /** A slider under the min and max boxes of a unique's mods. */
  rollSliders: boolean
  /** Says which explicit mods are prefixes and which are suffixes, in the stat filters. */
  affixChips: boolean
  /** The scroll wheel changes the number box under the pointer. */
  wheelNumbers: boolean
  /** Dragging a number box changes it, like Scalpel's own inputs. */
  scrubNumbers: boolean
  /** Shrinks the trade site's own header. */
  compactHeader: boolean
  /** Names the browser tab after its search. */
  tabTitle: boolean
  sidebarSide: 'left' | 'right'
  /** Collapsed/expanded is per-tab state (R32), not a setting. */
  sidebarWidth: number
  /** Slugs of the live searches Scalpel doesn't show items from, newest last. */
  liveMuted: string[]
  /** The bookmark folder last saved to, per game. */
  lastFolder: Partial<Record<Game, string>>
  /** The order of the Sellers page. */
  sellerSort: SellerSort
  theme: ThemeChoice
  fontScale: number
}

export const defaultSettings = (): Settings => ({
  enhancers: {
    equivalentPricing: true,
    highlightStats: true,
    regroupSimilars: true,
    maxSockets: true,
    pinnable: true,
    tierBadges: true,
    itemLinks: true,
    magebloodLegacies: true,
    addMods: true,
    oneLine: false,
  },
  fuzzyStats: false,
  itemMods: true,
  tierEntry: true,
  rollSliders: true,
  affixChips: true,
  wheelNumbers: false,
  scrubNumbers: false,
  compactHeader: false,
  tabTitle: true,
  sidebarSide: 'right',
  sidebarWidth: 340,
  liveMuted: [],
  lastFolder: {},
  sellerSort: 'count',
  theme: DEFAULT_THEME,
  fontScale: DEFAULT_FONT_SCALE,
})

const MAX_MUTED = 200

/** Strings only, once each at their newest place, the newest MAX_MUTED. */
function normalizeMuted(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const newestFirst = raw.filter((s): s is string => typeof s === 'string').reverse()
  return [...new Set(newestFirst)].slice(0, MAX_MUTED).reverse()
}

function normalizeLastFolder(raw: unknown): Settings['lastFolder'] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    ...(typeof r.poe1 === 'string' ? { poe1: r.poe1 } : {}),
    ...(typeof r.poe2 === 'string' ? { poe2: r.poe2 } : {}),
  }
}

function normalizeFontScale(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return DEFAULT_FONT_SCALE
  const clamped = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, raw))
  return Math.round(clamped * 100) / 100
}

/**
 * Fills missing or mistyped fields from defaults; a complete valid Settings passes through unchanged.
 * Unknown keys are dropped, including retired ones like `sidebarCollapsed` (R32), so the next write removes them.
 */
export function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings()
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Record<string, unknown>
  const en = (r.enhancers && typeof r.enhancers === 'object' ? r.enhancers : {}) as Record<string, unknown>
  const enhancers = { ...d.enhancers }
  for (const k of Object.keys(enhancers) as (keyof Settings['enhancers'])[]) {
    if (typeof en[k] === 'boolean') enhancers[k] = en[k] as boolean
  }
  return {
    enhancers,
    fuzzyStats: typeof r.fuzzyStats === 'boolean' ? r.fuzzyStats : d.fuzzyStats,
    itemMods: typeof r.itemMods === 'boolean' ? r.itemMods : d.itemMods,
    tierEntry: typeof r.tierEntry === 'boolean' ? r.tierEntry : d.tierEntry,
    rollSliders: typeof r.rollSliders === 'boolean' ? r.rollSliders : d.rollSliders,
    affixChips: typeof r.affixChips === 'boolean' ? r.affixChips : d.affixChips,
    wheelNumbers: typeof r.wheelNumbers === 'boolean' ? r.wheelNumbers : d.wheelNumbers,
    scrubNumbers: typeof r.scrubNumbers === 'boolean' ? r.scrubNumbers : d.scrubNumbers,
    compactHeader: typeof r.compactHeader === 'boolean' ? r.compactHeader : d.compactHeader,
    tabTitle: typeof r.tabTitle === 'boolean' ? r.tabTitle : d.tabTitle,
    sidebarSide: r.sidebarSide === 'left' || r.sidebarSide === 'right' ? r.sidebarSide : d.sidebarSide,
    sidebarWidth:
      typeof r.sidebarWidth === 'number' && Number.isFinite(r.sidebarWidth) ? r.sidebarWidth : d.sidebarWidth,
    liveMuted: normalizeMuted(r.liveMuted),
    lastFolder: normalizeLastFolder(r.lastFolder),
    sellerSort: r.sellerSort === 'total' || r.sellerSort === 'count' ? r.sellerSort : d.sellerSort,
    theme: THEME_CHOICES.find((c) => c === r.theme) ?? d.theme,
    fontScale: normalizeFontScale(r.fontScale),
  }
}

export interface SettingsState extends PersistedBase {
  settings: Settings
  update(patch: Partial<Omit<Settings, 'enhancers'>> & { enhancers?: Partial<Settings['enhancers']> }): void
}

export function createSettingsStore(deps: { kv: KeyValueStore; hub: ChangeHub }) {
  return createPersistedStore<SettingsState, Settings>({
    ...deps,
    key: KEYS.settings,
    normalize: (raw) => {
      const value = normalizeSettings(raw)
      return { value, dirty: raw !== undefined && JSON.stringify(raw) !== JSON.stringify(value) }
    },
    select: (s) => s.settings,
    apply: (v) => ({ settings: v }),
    build: (set) => ({
      settings: defaultSettings(),
      update: (patch) =>
        set((s) => ({
          settings: normalizeSettings({
            ...s.settings,
            ...patch,
            enhancers: { ...s.settings.enhancers, ...(patch.enhancers ?? {}) },
          }),
        })),
    }),
  })
}
