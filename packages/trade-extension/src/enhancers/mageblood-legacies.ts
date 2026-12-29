import type { Enhancer } from '../content/enhancers'
import { t } from '../messages'
import { createDecoHost, removeHosts } from './row-ui'

const ATTR = 'data-st-mageblood-legacy'
/** A Mageblood always has 4 legacies. */
const LEGACY_COUNT = 4
const LEGACY_LINE = /^legacy of ([a-z]+)$/i
const PER_DUPLICATE_LINE =
  /all mage['’]s legacies have (\d+)% increased effect per duplicate mage['’]s legacy you have/i

export interface LegacyTemplate {
  values: readonly number[]
  short: string
  full: string
}

export interface LegacyEffect {
  short: string
  full: string
}

/** Effects granted by PoE 2 Mageblood's "Mage's Legacy" modifiers, keyed by lowercase flask name. */
export const MAGEBLOOD_LEGACIES: Record<string, LegacyTemplate> = {
  amethyst: { values: [45], short: '+{0}% Chaos Res', full: '+{0}% to Chaos Resistance' },
  basalt: { values: [150], short: '{0}% inc. Armour', full: '{0}% increased Armour' },
  bismuth: { values: [45], short: '+{0}% All Ele Res', full: '+{0}% to all Elemental Resistances' },
  diamond: { values: [75], short: '{0}% inc. Crit Chance', full: '{0}% increased Critical Hit Chance' },
  gold: { values: [45], short: '{0}% inc. Item Rarity', full: '{0}% increased Rarity of Items found' },
  granite: { values: [2000], short: '+{0} Armour', full: '+{0} to Armour' },
  jade: { values: [2000], short: '+{0} Evasion', full: '+{0} to Evasion Rating' },
  quicksilver: { values: [30], short: '{0}% inc. Move Speed', full: '{0}% increased Movement Speed' },
  ruby: {
    values: [60, 5],
    short: '+{0}% Fire Res, +{1}% Max',
    full: '+{0}% to Fire Resistance, +{1}% to Maximum Fire Resistance',
  },
  sapphire: {
    values: [60, 5],
    short: '+{0}% Cold Res, +{1}% Max',
    full: '+{0}% to Cold Resistance, +{1}% to Maximum Cold Resistance',
  },
  silver: { values: [30], short: '{0}% inc. Skill Speed', full: '{0}% increased Skill Speed' },
  stibnite: { values: [150], short: '{0}% inc. Evasion', full: '{0}% increased Evasion Rating' },
  sulphur: {
    values: [60],
    short: '{0}% inc. Damage, Consecrated Ground',
    full: '{0}% increased Damage, creates Consecrated Ground within 2.5 metres while stationary',
  },
  topaz: {
    values: [60, 5],
    short: '+{0}% Lightning Res, +{1}% Max',
    full: '+{0}% to Lightning Resistance, +{1}% to Maximum Lightning Resistance',
  },
}

/** Integer math avoids float drift (e.g. 45 * 1.4 = 62.9999...) when flooring scaled stats. */
export function scaleValue(base: number, increasedEffect: number): number {
  return Math.floor((base * (100 + increasedEffect)) / 100)
}

/** Fills in the values. With duplicates, each one is followed by its scaled value: `+2000 (2800) Armour`. */
function legacyEffect(template: LegacyTemplate, increasedEffect: number): LegacyEffect {
  const fill = (s: string) =>
    s.replace(/\{(\d+)\}(%?)/g, (_, i: string, pct: string) => {
      const base = template.values[Number(i)]
      return increasedEffect > 0 ? `${base}${pct} (${scaleValue(base, increasedEffect)}${pct})` : `${base}${pct}`
    })
  return { short: fill(template.short), full: fill(template.full) }
}

/** The lowercase flask name of a `Legacy of <Flask>` line, known to us or not; null for any other mod. */
function legacyName(modText: string): string | null {
  return LEGACY_LINE.exec(modText.replace(/\s+/g, ' ').trim())?.[1].toLowerCase() ?? null
}

/** Parses the `% increased effect per duplicate Mage's Legacy` roll, or returns 0 if absent. */
export function parsePerDuplicateEffect(texts: Iterable<string>): number {
  for (const text of texts) {
    const match = PER_DUPLICATE_LINE.exec(text.replace(/\s+/g, ' ').trim())
    if (match) return Number(match[1])
  }
  return 0
}

/**
 * Duplicates the way Scalpel's price check counts them (src/main/trade/stat-matcher/producers/mageblood.ts):
 * 4 minus the different legacies, so it holds whether the listing repeats a legacy or names it once.
 */
export function countDuplicates(texts: Iterable<string>): number {
  const names = new Set<string>()
  for (const text of texts) {
    const name = legacyName(text)
    if (name) names.add(name)
  }
  return names.size === 0 ? 0 : Math.max(0, LEGACY_COUNT - names.size)
}

/** Puts what each legacy grants beside its name on PoE2 Mageblood listings, once for a repeated legacy. */
export const magebloodLegacies: Enhancer = {
  name: 'magebloodLegacies',
  apply(row, listing, ctx) {
    removeHosts(row, ATTR)
    if (ctx.location.game !== 'poe2' || listing.item.name !== 'Mageblood') return
    const { modLine, modStatAttr } = ctx.selectors
    const lines: Array<{ field: Element; name: string }> = []
    for (const line of row.querySelectorAll<HTMLElement>(modLine)) {
      const field = line.querySelector(`[${modStatAttr}]`) ?? line.querySelector('.s') ?? line
      const name = legacyName(field.textContent ?? '')
      if (name && Object.hasOwn(MAGEBLOOD_LEGACIES, name)) lines.push({ field, name })
    }
    if (lines.length === 0) return

    const texts = listing.item.mods.map((m) => m.text)
    const count = countDuplicates(texts)
    const percent = count * parsePerDuplicateEffect(texts)
    const seen = new Set<string>()

    for (const { field, name } of lines) {
      // Only one of each legacy applies, so a repeat gets no effect of its own.
      if (seen.has(name)) continue
      seen.add(name)
      const effect = legacyEffect(MAGEBLOOD_LEGACIES[name], percent)
      const { host, root } = createDecoHost(row, ATTR)
      host.style.marginLeft = '10px'
      // Centers our smaller capitals (8px high) on the site's, whose text size depends on the view.
      host.style.fontSize = 'inherit'
      host.style.verticalAlign = 'calc((0.73em - 8px) / 2)'
      const note = row.ownerDocument.createElement('span')
      note.className = 'st-mod-note'
      note.textContent = effect.short
      note.title =
        percent > 0
          ? t(count === 1 ? 'legacy_scaled_title_one' : 'legacy_scaled_title_many', {
              effect: effect.full,
              percent,
              count,
            })
          : effect.full
      root.append(note)
      // Inside the mod's text, so the gap is the same in every view: the compact ones have no padding around it.
      field.append(host)
    }
  },
  cleanup(row) {
    removeHosts(row, ATTR)
  },
}
