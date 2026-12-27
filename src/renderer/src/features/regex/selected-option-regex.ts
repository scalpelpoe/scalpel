/** Based on poe2.re's selectedOptionRegex, shared by the waystone, tablet and relic tabs. */

import type { RegexTradeMod } from '@shared/contracts/regex'

interface RangedMod {
  regex: string
  /** Display text with `#` roll placeholders. */
  text: string
  ranges: number[][]
}

/** Which side of the mod's first rolled number its regex fragment sits on. Undefined when
 *  the fragment spans the number (or there is none), so no value term can be placed. */
export function numericRegexPosition(mod: Pick<RangedMod, 'regex' | 'text'>): 'before' | 'after' | undefined {
  const numberIndex = mod.text.indexOf('#')
  if (numberIndex === -1) return undefined
  try {
    const match = new RegExp(mod.regex, 'i').exec(mod.text.replaceAll('#', '0'))
    if (!match) return undefined
    if (match.index + match[0].length <= numberIndex) return 'before'
    if (match.index > numberIndex) return 'after'
  } catch {
    // The game's regex dialect isn't guaranteed to compile in JS; treat it as unplaceable.
  }
  return undefined
}

/** Mod fragment plus, when a minimum is set, its bounded value term on the side of the
 *  fragment the number is printed. A falsy value means "any roll". */
export function selectedOptionRegex(
  mod: RangedMod,
  value: number | undefined,
  boundedValue: (min: string, max: string) => string,
): string {
  const range = mod.ranges[0]
  if (!value || !range) return mod.regex
  const position = numericRegexPosition(mod)
  if (!position) return mod.regex
  // Some penalties are listed strongest first, e.g. -(10-3)% maximum resistances.
  const valueRegex = boundedValue(String(value), String(Math.max(...range)))
  return position === 'before' ? `${mod.regex}.*${valueRegex}` : `${valueRegex}.*${mod.regex}`
}

/** Mod id -> "min-max" placeholder for its value input. Mods missing from the map take no
 *  value: no roll range, a fractional one, or a fragment that spans the number. */
export function buildRangeHints(mods: Array<RangedMod & { id: number }>): Map<number, string> {
  const hints = new Map<number, string>()
  for (const mod of mods) {
    const range = mod.ranges[0]
    if (range?.length !== 2 || !range.every(Number.isInteger) || !numericRegexPosition(mod)) continue
    hints.set(mod.id, `${Math.min(...range)}-${Math.max(...range)}`)
  }
  return hints
}

/** Selected mods for a trade search, each with its slider value. A value whose slider isn't
 *  shown (no range hint) is left out, as it is from the regex. */
export function selectedTradeMods(
  mods: Array<{ id: number; text: string }>,
  selected: ReadonlySet<number>,
  values: Record<number, number>,
  rangeHints: ReadonlyMap<number, string>,
): RegexTradeMod[] {
  return mods
    .filter((mod) => selected.has(mod.id))
    .map((mod) => {
      const min = rangeHints.has(mod.id) ? values[mod.id] : undefined
      return min ? { text: mod.text, min } : { text: mod.text }
    })
}
