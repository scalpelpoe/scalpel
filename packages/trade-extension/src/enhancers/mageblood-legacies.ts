import type { Enhancer } from '../content/enhancers'
import { createShadowHost } from '../content/shadow'
import { removeHosts } from './row-ui'

const ATTR = 'data-st-mageblood-legacy'
const LEGACY_LINE = /^legacy of ([a-z]+)$/i

export interface LegacyEffect {
  short: string
  full: string
}

/** Effects granted by PoE 2 Mageblood's "Mage's Legacy" modifiers, keyed by lowercase flask name. */
export const MAGEBLOOD_LEGACIES: Record<string, LegacyEffect> = {
  amethyst: { short: '+45% Chaos Res', full: '+45% to Chaos Resistance' },
  basalt: { short: '150% inc. Armour', full: '150% increased Armour' },
  bismuth: { short: '+45% All Ele Res', full: '+45% to all Elemental Resistances' },
  diamond: { short: '75% inc. Crit Chance', full: '75% increased Critical Hit Chance' },
  gold: { short: '45% inc. Item Rarity', full: '45% increased Rarity of Items found' },
  granite: { short: '+2000 Armour', full: '+2000 to Armour' },
  jade: { short: '+2000 Evasion', full: '+2000 to Evasion Rating' },
  quicksilver: { short: '30% inc. Move Speed', full: '30% increased Movement Speed' },
  ruby: { short: '+60% Fire Res, +5% Max', full: '+60% to Fire Resistance, +5% to Maximum Fire Resistance' },
  sapphire: { short: '+60% Cold Res, +5% Max', full: '+60% to Cold Resistance, +5% to Maximum Cold Resistance' },
  silver: { short: '30% inc. Skill Speed', full: '30% increased Skill Speed' },
  stibnite: { short: '150% inc. Evasion', full: '150% increased Evasion Rating' },
  sulphur: {
    short: '60% inc. Damage, Consecrated Ground',
    full: '60% increased Damage, creates Consecrated Ground within 2.5 metres while stationary',
  },
  topaz: {
    short: '+60% Lightning Res, +5% Max',
    full: '+60% to Lightning Resistance, +5% to Maximum Lightning Resistance',
  },
}

/** Returns the effect text for a `Legacy of <Flask>` mod line, or null when not a known legacy. */
export function legacyEffect(modText: string): LegacyEffect | null {
  const match = LEGACY_LINE.exec(modText.replace(/\s+/g, ' ').trim())
  if (!match) return null
  const key = match[1].toLowerCase()
  return Object.hasOwn(MAGEBLOOD_LEGACIES, key) ? MAGEBLOOD_LEGACIES[key] : null
}

/** Annotates each `Legacy of <Flask>` mod line on PoE 2 Mageblood listings with its effect. */
export const magebloodLegacies: Enhancer = {
  name: 'magebloodLegacies',
  apply(row, listing, ctx) {
    removeHosts(row, ATTR)
    if (ctx.location.game !== 'poe2') return
    if (!listing.item.mods.some((m) => legacyEffect(m.text) !== null)) return
    const { modLine, modStatAttr } = ctx.selectors
    for (const line of row.querySelectorAll<HTMLElement>(modLine)) {
      const text = (line.querySelector(`[${modStatAttr}]`) ?? line.querySelector('.s') ?? line).textContent ?? ''
      const effect = legacyEffect(text)
      if (!effect) continue
      const { host, root } = createShadowHost(row.ownerDocument)
      host.setAttribute(ATTR, '')
      host.style.display = 'block'
      host.style.textAlign = 'inherit'
      host.style.margin = '-1px 0 3px'
      const note = row.ownerDocument.createElement('span')
      note.className = 'st-mod-note'
      note.textContent = effect.short
      note.title = effect.full
      root.append(note)
      line.append(host)
    }
  },
  cleanup(row) {
    removeHosts(row, ATTR)
  },
}
