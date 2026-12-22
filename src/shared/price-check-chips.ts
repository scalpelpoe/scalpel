/** Misc rows Scalpel shows as Yes/No/Any chips (FilterChip `yesno` mode). */
export const TERNARY_CHIP_IDS: ReadonlySet<string> = new Set([
  'misc.corrupted',
  'misc.twice_corrupted',
  'misc.mirrored',
  'misc.fractured',
  'misc.vestigial',
  'misc.foulborn',
  'misc.sanctified',
  'misc.veiled',
])

/** Misc rows Scalpel shows as Min/Max/Off chips (FilterChip `minmax` mode). */
export const MINMAX_CHIP_IDS: ReadonlySet<string> = new Set(['misc.ilvl'])

/** The fields of a price-check filter row that say what it searches for (main's and the renderer's StatFilter). */
export interface ChipRow {
  id: string
  text: string
  enabled: boolean
  min: number | null
  max: number | null
  option?: number | string
  displayValue?: string
  chipState?: 'yes' | 'no' | 'min' | 'max'
}

/** Effective state of a chip or option row, appended to its text so the row says what it filters. */
export function lockedSuffix(f: ChipRow): string {
  if (f.option !== undefined) {
    const label = String(f.displayValue ?? f.option)
    return f.text.includes(label) ? '' : `: ${label}`
  }
  if (f.chipState === 'yes') return /:\s*yes$/i.test(f.text) ? '' : ': Yes'
  if (f.chipState === 'no') return /:\s*no$/i.test(f.text) ? '' : ': No'
  if (f.chipState === 'min') return ' (min)'
  if (f.chipState === 'max') return ' (max)'
  // A minmax row bounded on both ends has no chip state; spell the bounds out.
  if (MINMAX_CHIP_IDS.has(f.id) && f.enabled && f.min !== null && f.max !== null) return ` (${f.min} to ${f.max})`
  return ''
}
