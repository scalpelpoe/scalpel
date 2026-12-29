/** Special categories GGG tags onto a folded `explicitMods` entry. */
export const MOD_CATEGORY_FLAGS = ['fractured', 'crafted', 'desecrated', 'mutated'] as const
export type ModCategory = (typeof MOD_CATEGORY_FLAGS)[number]

/** A single entry in a trade-fetch item's `*Mods` array.
 *
 *  PoE1 (and, as of 2026-06, PoE2 *implicit* mods) send a plain string. PoE2's
 *  /api/trade2 now sends the *explicit-family* mods (explicit/fractured/crafted/
 *  desecrated/enchant) as objects: the display text moves to `description` and
 *  the per-mod tier/magnitude data that used to live only in `extended.mods`
 *  (now absent for explicits) is inlined under `mods`. Consumers must read the
 *  text via `modEntryText` rather than assuming a string -- treating the object
 *  as a string threw `t.replace is not a function` for every PoE2 search.
 *
 *  As of 2026-07, GGG additionally folds the whole explicit family into a
 *  single `explicitMods` array on both /api/trade and /api/trade2: the
 *  dedicated `fracturedMods`/`craftedMods`/`desecratedMods`/`mutatedMods`
 *  arrays are gone, and each entry instead tags its own category via
 *  `domain`/`flags`. See `modEntryCategory`. */
export type FetchItemMod =
  | string
  | {
      description: string
      hash?: string
      domain?: string
      flags?: Partial<Record<ModCategory, boolean>>
      mods?: Array<{
        // name/tier are omitted for fixed unique rolls (only magnitudes present).
        name?: string
        tier?: string
        level?: number
        magnitudes: Array<{ hash?: string; min: string; max: string }> | null
      }>
    }

/** Display text of a `*Mods` entry regardless of which shape GGG sent. */
export function modEntryText(e: FetchItemMod | undefined): string {
  return typeof e === 'string' ? e : (e?.description ?? '')
}

/** Which special category a folded `explicitMods` entry belongs to, or null for a
 *  plain explicit. `domain` mirrors the flag for fractured/crafted/desecrated but
 *  stays 'explicit' for foulborn (mutated), so `flags` is the authoritative signal. */
export function modEntryCategory(e: FetchItemMod | undefined): ModCategory | null {
  if (!e || typeof e === 'string') return null
  for (const c of MOD_CATEGORY_FLAGS) if (e.flags?.[c]) return c
  const d = e.domain as ModCategory | undefined
  return d && (MOD_CATEGORY_FLAGS as readonly string[]).includes(d) ? d : null
}
