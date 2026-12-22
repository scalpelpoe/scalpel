import { resolveCssVars } from '@shared/theme/derive'
import type { ThemePalette } from '@shared/theme/palette'
import { PRESETS_BY_ID } from '@shared/theme/presets'
import type { Game } from '../site/location'

/** What the user picks. `game` follows the trade site they are on. */
export const THEME_CHOICES = ['charcoal', 'game', 'navy', 'mono'] as const
export type ThemeChoice = (typeof THEME_CHOICES)[number]
export const DEFAULT_THEME: ThemeChoice = 'charcoal'

/** Ids of Scalpel's own presets (src/shared/theme/presets.ts). */
export type ThemeId = 'charcoal' | 'poe1' | 'poe2' | 'default' | 'mono'

/** The preset for a choice. Outside a trade page there is no game to follow, so `game` is the default theme. */
export function themeFor(choice: ThemeChoice, game: Game | null): ThemeId {
  if (choice === 'game') return game ?? 'charcoal'
  return choice === 'navy' ? 'default' : choice
}

export const paletteOf = (id: ThemeId): ThemePalette => PRESETS_BY_ID[id].palette

/** These presets' own hover color is as dark as a button on our panel, so a hovered button would not show. */
const HOVER: Partial<Record<ThemeId, string>> = { poe2: '#3a3836', mono: '#2e2e34' }

export function themeVars(id: ThemeId): Record<string, string> {
  const vars = resolveCssVars(paletteOf(id))
  return HOVER[id] ? { ...vars, '--bg-hover': HOVER[id] } : vars
}

/** One rule per theme for a shadow host's `data-theme`. They beat the sheets' own `:host` colors. */
export const THEME_CSS = (['charcoal', 'poe1', 'poe2', 'default', 'mono'] as const)
  .map((id) => {
    const vars = Object.entries(themeVars(id)).map(([k, v]) => `${k}:${v}`)
    return `:host([data-theme='${id}']){${vars.join(';')}}`
  })
  .join('\n')
