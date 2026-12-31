/** How widely a price-check override applies. A unique is matched by name; base and class only cover non-uniques. */
export type OverrideScopeKind = 'unique' | 'base' | 'class' | 'all'

export interface OverrideScope {
  kind: OverrideScopeKind
  /** Unique name, base type or item class. Empty for `all`. */
  value: string
}

/** The filter an override is about. Rows can share a trade id and differ only by option. */
export interface OverrideTarget {
  id: string
  option?: string | number
}

/** One saved "tick this by default" choice. */
export interface PriceCheckOverride extends OverrideTarget {
  scope: OverrideScopeKind
  value: string
  enabled: boolean
  /** The row's text when it was saved. Names the override when nothing better exists. */
  text?: string
}

/** A row of the settings list: a saved override, or a learned preference shown beside them. */
export interface ListedOverride extends PriceCheckOverride {
  learned?: true
}

export interface OverrideListEntry extends ListedOverride {
  name: string
}

/** What applies to one item: its scopes, narrow to wide, and every override saved at them. */
export interface ItemOverrides {
  scopes: OverrideScope[]
  entries: PriceCheckOverride[]
}

/** Targets that aren't one filter: a preset chip, or how every fractured mod is treated. */
export const BASE_CHOICE = 'choice.base'
export const CRAFTING_READY_CHOICE = 'choice.crafting_ready'
export const EXACT_CHOICE = 'choice.exact'
export const FRACTURED_MODS_CHOICE = 'choice.fractured_mods'

export function isChoice(id: string): boolean {
  return id.startsWith('choice.')
}

export const NO_OVERRIDES: ItemOverrides = { scopes: [], entries: [] }

/** Timeless chips are mutually exclusive and have their own setting. Two of Forbidden Shako's random
 *  supports can share one trade id, and ticking both matches nothing (#564). */
export function isOverridable(f: { type: string; randomSupport?: boolean }): boolean {
  return f.type !== 'timeless' && !f.randomSupport
}

/** The item level chip, a synthetic item's preset Item Level row and a warrant's Mercenary Level row all
 *  use `misc.ilvl` on trade. They are different choices to a player, so the rows get their own ids here. */
export function overrideTarget(f: {
  id: string
  type: string
  text: string
  option?: string | number
}): OverrideTarget {
  if (f.id === 'misc.ilvl' && f.type !== 'misc') {
    return { id: f.text === 'Mercenary Level' ? 'misc.mercenary_level' : 'misc.synthetic_ilvl' }
  }
  // These options are what this item rolled, not a different filter.
  if (f.option === undefined || f.type === 'ultimatum' || f.id === 'map.chart_shape') return { id: f.id }
  return { id: f.id, option: f.option }
}

/** The override saved for this filter at one scope. An entry without an option covers every option of its
 *  id (pins from before options were saved), and gives way to one for this exact option. */
export function entryAtScope(
  entries: PriceCheckOverride[],
  scope: OverrideScope,
  target: OverrideTarget,
): PriceCheckOverride | undefined {
  const here = entries.filter((e) => e.scope === scope.kind && e.value === scope.value && e.id === target.id)
  return (
    here.find((e) => e.option !== undefined && e.option === target.option) ?? here.find((e) => e.option === undefined)
  )
}

/** The override that decides this filter: the one at the narrowest scope. */
export function winningOverride(
  { scopes, entries }: ItemOverrides,
  target: OverrideTarget,
): PriceCheckOverride | undefined {
  for (const scope of scopes) {
    const entry = entryAtScope(entries, scope, target)
    if (entry) return entry
  }
  return undefined
}

/** Whether two entries are for the same filter at the same scope, whatever they say. */
export function sameOverride(a: PriceCheckOverride, b: PriceCheckOverride): boolean {
  return a.scope === b.scope && a.value === b.value && a.id === b.id && a.option === b.option
}
