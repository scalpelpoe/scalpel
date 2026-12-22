// @vitest-environment jsdom
import { resolveCssVars } from '@shared/theme/derive'
import { PRESETS_BY_ID } from '@shared/theme/presets'
import { describe, expect, it } from 'vitest'
import { createShadowHost, setTheme } from '../content/shadow'
import { defaultSettings, normalizeSettings } from './store'
import { THEME_CSS, themeFor, themeVars } from './theme'

describe('themes', () => {
  it('starts on charcoal, also for settings saved before themes and for an unknown one', () => {
    const { theme: _, ...older } = defaultSettings()
    expect(defaultSettings().theme).toBe('charcoal')
    expect(normalizeSettings(older).theme).toBe('charcoal')
    expect(normalizeSettings({ ...older, theme: 'neon' }).theme).toBe('charcoal')
    expect(normalizeSettings({ ...older, theme: 'mono' }).theme).toBe('mono')
  })

  it('Game follows the page, the others do not', () => {
    expect(themeFor('game', 'poe1')).toBe('poe1')
    expect(themeFor('game', 'poe2')).toBe('poe2')
    expect(themeFor('game', null)).toBe('charcoal')
    expect(themeFor('navy', 'poe2')).toBe('default')
  })

  it("has Scalpel's preset colors, with a hover color that shows on PoE2 and Black/White", () => {
    for (const id of ['charcoal', 'poe1', 'default'] as const)
      expect(themeVars(id)).toEqual(resolveCssVars(PRESETS_BY_ID[id].palette))
    for (const id of ['poe2', 'mono'] as const) {
      const { '--bg-hover': hover, ...rest } = themeVars(id)
      const { '--bg-hover': own, ...preset } = resolveCssVars(PRESETS_BY_ID[id].palette)
      expect(rest).toEqual(preset)
      expect(hover).not.toBe(own)
    }
    expect(THEME_CSS).toContain(":host([data-theme='mono']){")
  })

  it('recolors the hosts on the page and the ones made later', () => {
    const { host } = createShadowHost(document)
    document.body.append(host)
    setTheme(document, 'mono')
    expect(host.dataset.theme).toBe('mono')
    expect(createShadowHost(document).host.dataset.theme).toBe('mono')
    setTheme(document, 'charcoal')
    expect(host.dataset.theme).toBe('charcoal')
  })
})
