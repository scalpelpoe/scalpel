import type { Enhancer } from '../content/enhancers'
import { createShadowHost } from '../content/shadow'
import { removeHosts } from './row-ui'

const ATTR = 'data-st-mageblood-legacy'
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

function formatLegacy(template: LegacyTemplate, increasedEffect: number): LegacyEffect {
  const fill = (s: string) =>
    s.replace(/(\+?)\{(\d+)\}(%?)/g, (_, sign: string, i: string, pct: string) => {
      const base = template.values[Number(i)]
      if (base === undefined) return ''
      if (increasedEffect <= 0) return `${sign}${base}${pct}`
      return `${sign}${base}${pct} (${sign}${scaleValue(base, increasedEffect)}${pct})`
    })
  return { short: fill(template.short), full: fill(template.full) }
}

function legacyKey(modText: string): string | null {
  const match = LEGACY_LINE.exec(modText.replace(/\s+/g, ' ').trim())
  if (!match) return null
  const key = match[1].toLowerCase()
  return Object.hasOwn(MAGEBLOOD_LEGACIES, key) ? key : null
}

/** Parses the `% increased effect per duplicate Mage's Legacy` roll, or returns 0 if absent. */
export function parsePerDuplicateEffect(texts: Iterable<string>): number {
  for (const text of texts) {
    const match = PER_DUPLICATE_LINE.exec(text.replace(/\s+/g, ' ').trim())
    if (match) return Number(match[1])
  }
  return 0
}

/** Returns the effect text for a `Legacy of <Flask>` mod line, or null when not a known legacy. */
export function legacyEffect(modText: string, increasedEffect = 0): LegacyEffect | null {
  const key = legacyKey(modText)
  return key ? formatLegacy(MAGEBLOOD_LEGACIES[key], increasedEffect) : null
}

/** Annotates each `Legacy of <Flask>` mod line on PoE 2 Mageblood listings with its scaled effect. */
export const magebloodLegacies: Enhancer = {
  name: 'magebloodLegacies',
  apply(row, listing, ctx) {
    removeHosts(row, ATTR)
    if (ctx.location.game !== 'poe2') return
    if (!listing.item.mods.some((m) => legacyKey(m.text) !== null)) return
    const { modLine, modStatAttr } = ctx.selectors
    const matches: Array<{ line: HTMLElement; key: string }> = []
    for (const line of row.querySelectorAll<HTMLElement>(modLine)) {
      const text = (line.querySelector(`[${modStatAttr}]`) ?? line.querySelector('.s') ?? line).textContent ?? ''
      const key = legacyKey(text)
      if (key) matches.push({ line, key })
    }
    if (matches.length === 0) return

    const distinct = new Set(matches.map((m) => m.key)).size
    const duplicates = matches.length - distinct
    const perDuplicate = duplicates > 0 ? parsePerDuplicateEffect(listing.item.mods.map((m) => m.text)) : 0
    const increasedEffect = duplicates * perDuplicate
    const seen = new Set<string>()

    for (const { line, key } of matches) {
      const { host, root } = createShadowHost(row.ownerDocument)
      host.setAttribute(ATTR, '')
      host.style.display = 'block'
      host.style.textAlign = 'inherit'
      host.style.margin = '-1px 0 3px'
      const note = row.ownerDocument.createElement('span')
      note.className = 'st-mod-note'
      if (seen.has(key)) {
        note.textContent = perDuplicate > 0 ? `duplicate (+${perDuplicate}% effect)` : 'duplicate'
        note.title =
          perDuplicate > 0
            ? `Duplicate Mage's Legacy (+${perDuplicate}% increased effect to all Mage's Legacies)`
            : "Duplicate Mage's Legacy"
      } else {
        seen.add(key)
        const effect = formatLegacy(MAGEBLOOD_LEGACIES[key], increasedEffect)
        note.textContent = effect.short
        note.title =
          increasedEffect > 0
            ? `${effect.full} (+${increasedEffect}% from ${duplicates} ${duplicates === 1 ? 'duplicate' : 'duplicates'})`
            : effect.full
      }
      root.append(note)
      line.append(host)
    }
  },
  cleanup(row) {
    removeHosts(row, ATTR)
  },
}
