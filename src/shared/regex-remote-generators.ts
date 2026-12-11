import type { RegexPreset } from './types'

/** Generator key a preset belongs to. Legacy presets predate the field and are
 *  all Maps presets, matching the pads' grouping. */
export function generatorOf(preset: RegexPreset): string {
  return preset.generator ?? 'maps'
}

/** Per-game generator order and labels for the Regex Remote pads. Mirrors the
 *  regex tab's generator lists (GENERATORS_POE1 / GENERATORS_POE2), which aren't
 *  exported - importing them would pull the whole generator component tree into
 *  the pad bundle. If you add a generator there, add it here too or the pad will
 *  silently omit it. */
export const REGEX_REMOTE_GENERATORS: Record<1 | 2, Array<{ key: string; label: string }>> = {
  1: [
    { key: 'maps', label: 'Maps' },
    { key: 'vendor', label: 'Vendor' },
    { key: 'flasks', label: 'Flasks' },
    { key: 'items', label: 'Items' },
    { key: 'beasts', label: 'Beasts' },
    { key: 'custom', label: 'Custom' },
  ],
  2: [
    { key: 'waystones', label: 'Waystones' },
    { key: 'tablet', label: 'Tablet' },
    { key: 'vendor', label: 'Vendor' },
    { key: 'relic', label: 'Relic' },
    { key: 'custom', label: 'Custom' },
  ],
}

/** De-duplicated union of both games' generator keys. */
export const ALL_REGEX_REMOTE_KEYS: string[] = [
  ...new Set([...REGEX_REMOTE_GENERATORS[1], ...REGEX_REMOTE_GENERATORS[2]].map((g) => g.key)),
]

export function regexRemotePadId(key: string): string {
  return `regex-remote-${key}`
}
