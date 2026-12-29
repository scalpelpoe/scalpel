import { t } from '../messages'
import type { SiteSelectors } from './selectors'

export const UNTITLED_SEARCH = t('search_untitled')

/** Mods kept per search: the sidebar shows them on one line. */
const MODS_MAX = 10
/** Mods a suggested bookmark title names. */
const TITLE_MODS = 2
/** The title field's own limit. */
export const TITLE_MAX = 120

// The search panel's Vue multiselect markup (same on all three sites, see test/fixtures).
const PANEL = '.search-panel'
const ITEM_SEARCH = '.search-left'
const TYPE_GROUP = '.search-advanced-items .filter-group'
const PROPERTY = '.filter-property'
/** A multiselect the user (or the URL's query) moved off its default. */
const SET_SELECT = '.multiselect.modified'
const SELECTED_LABEL = '.multiselect__single'

/** The site has drawn its search panel. */
export const hasSearchPanel = (doc: Document): boolean => doc.querySelector(PANEL) !== null

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/**
 * A title for the search on screen, from what the user sees selected:
 * the picked item name, else the set type filters ("Ring (Rare)"), else the typed
 * item search text, else "Untitled search". Selections are read from rendered labels, not input values,
 * since Vue keeps the inputs empty once a choice is made.
 */
export function recommendTitle(doc: Document, sel: SiteSelectors): string {
  const panel = doc.querySelector(PANEL)
  if (!panel) return UNTITLED_SEARCH

  const search = panel.querySelector(ITEM_SEARCH)
  const itemName = text(search?.querySelector(SELECTED_LABEL))
  if (itemName) return itemName

  // The first filter group is Type Filters: category, rarity, then the rest in page order.
  const group = panel.querySelector(TYPE_GROUP)
  const labels: string[] = []
  for (const prop of group?.querySelectorAll(PROPERTY) ?? []) {
    if (!prop.querySelector(sel.filterLabel)) continue
    const select = prop.querySelector(SET_SELECT)
    const label = text(select?.querySelector(SELECTED_LABEL))
    if (label) labels.push(label)
  }
  if (labels.length > 0) {
    const [head, ...rest] = labels
    return rest.length > 0 ? `${head} (${rest.join(', ')})` : head
  }

  const typed = (search?.querySelector('input') as HTMLInputElement | null)?.value.trim()
  return typed || UNTITLED_SEARCH
}

/** A filter title's own text: the site prefixes a stat's with a mutate-type badge ("explicit"). */
export function filterTitleText(el: Element): string {
  let out = ''
  for (const n of el.childNodes) {
    if (n.nodeType === 1 && (n as Element).classList.contains('mutate-type')) continue
    out += n.textContent ?? ''
  }
  return out
}

/** A stat filter's label without its number: "+#% to Fire Resistance" is "Fire Resistance". */
function modName(label: string): string {
  return label
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[+-]?#%? (?:to |increased |additional )?/, '')
    .replace(/^Adds # to # /, 'Adds ')
    .replace(/ \(Local\)$/, '')
}

/** For each stat filter of a query, in page order: whether it asks for its stat. */
function askedFor(query: unknown): boolean[] {
  const stats = (query as { stats?: unknown } | null | undefined)?.stats
  if (!Array.isArray(stats)) return []
  return stats.flatMap((g: { type?: unknown; disabled?: unknown; filters?: unknown } | null) =>
    Array.isArray(g?.filters)
      ? g.filters.map(
          (f: { disabled?: unknown } | null) => g.type !== 'not' && g.disabled !== true && f?.disabled !== true,
        )
      : [],
  )
}

/**
 * The mods the search on screen asks for, by the names in the stat filters. `query` says which of them are
 * switched off or excluded; when it doesn't line up with the page, all of them count.
 */
export function searchedMods(doc: Document, sel: SiteSelectors, query: unknown): string[] {
  const labels = [...doc.querySelectorAll(`${PANEL} .filter`)].flatMap((row) => {
    const label = row.querySelector(sel.filterLabel)
    return label?.querySelector('.mutate-type') ? [modName(filterTitleText(label))] : []
  })
  const asked = askedFor(query)
  const used = asked.length === labels.length ? labels.filter((_, i) => asked[i]) : labels
  return [...new Set(used.filter(Boolean))].slice(0, MODS_MAX)
}

/** What players call these mods, applied in order. Anything else keeps the site's words. */
const SHORT: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Rarity of Items found$/i, 'Rarity'],
  [/^Quantity of Items found$/i, 'Quantity'],
  [/^Regenerate #%?(?: of)? (?:maximum )?(Life|Mana|Energy Shield) per second$/i, '$1 Regen'],
  [/^(Life|Mana) Regeneration Rate$/i, '$1 Regen'],
  [/^Level of (?:all )?(.*?)Skills?(?: Gems)?$/i, '+$1Skills'],
  [/^total (?:to )?/i, ''],
  [/^Global /i, ''],
  [/^maximum (?!.*\bResistance)/i, ''],
  [/\bEnergy Shield\b/gi, 'ES'],
  [/\bEvasion Rating\b/gi, 'Evasion'],
  [/\bCritical (?:Strike|Hit) Chance\b/gi, 'Crit Chance'],
  [/\bCritical Strike Multiplier\b/gi, 'Crit Multi'],
  [/\bCritical Damage Bonus\b/gi, 'Crit Damage'],
  [/\bMovement Speed\b/gi, 'Move Speed'],
  [/\bPhysical\b/gi, 'Phys'],
  [/\bElemental\b/gi, 'Ele'],
  [/\bResistances?\b/gi, 'Res'],
  [/\bmaximum\b/gi, 'Max'],
  [/\bStrength\b/gi, 'Str'],
  [/\bDexterity\b/gi, 'Dex'],
  [/\bIntelligence\b/gi, 'Int'],
]

/** "maximum Life" is "Life", "Fire Resistance" is "Fire Res". */
export function shortModName(name: string): string {
  const short = SHORT.reduce((s, [from, to]) => s.replace(from, to), name).trim()
  return short.charAt(0).toUpperCase() + short.slice(1)
}

/** A suggested bookmark title: the search's own, plus its first mods in short. */
export function titleWithMods(title: string, mods: readonly string[]): string {
  if (mods.length === 0) return title
  const named = mods.slice(0, TITLE_MODS).map(shortModName).join(', ')
  return (title === UNTITLED_SEARCH ? named : `${title}: ${named}`).slice(0, TITLE_MAX)
}
