/** Faithful port of poe2.re's relic regex builder (poe2/src/pages/relic/RelicResult.ts);
 *  relic-engine.test.ts checks parity against the verbatim fixture.
 *
 *  Quirks preserved from poe2.re, bug-for-bug:
 *   - "any" joins every selected token (prefix + suffix) into one quoted alternation.
 *   - "both" emits one quoted group per non-empty affix side (semantically: at least
 *     one prefix AND at least one suffix). When only one side is selected, the empty
 *     side is filtered out and "both" degrades to a single group.
 *   - round10 is hardcoded off for relics. */

import type { RelicMod } from '@shared/data/regex/relic-mods'
import { generateBoundedValueRegex } from './number-regex-current'
import { selectedOptionRegex } from './selected-option-regex'

export type RelicMatchType = 'any' | 'both'

export interface RelicSelections {
  /** Mod ids the user wants to match (prefix or suffix). */
  want: Set<number>
  /** Per-mod magnitude threshold keyed by mod id. Falsy (0/undefined) = bare token. */
  wantValues: Record<number, number>
  matchType: RelicMatchType
}

/** A chosen minimum becomes a bounded [value..modMax] term next to the mod's fragment. */
function modToken(mod: RelicMod, value: number | undefined): string {
  return selectedOptionRegex(mod, value, (min, max) => generateBoundedValueRegex(min, max, false))
}

export function buildRelicRegex(args: { mods: RelicMod[]; selections: RelicSelections }): string {
  const { mods, selections } = args
  const { want, wantValues, matchType } = selections

  const sideFor = (affix: RelicMod['affix']): string =>
    mods
      .filter((m) => m.affix === affix && want.has(m.id))
      .map((m) => modToken(m, wantValues[m.id]))
      .join('|')

  const modifiers = [sideFor('PREFIX'), sideFor('SUFFIX')].filter((e) => e !== '')
  if (modifiers.length === 0) return ''
  if (matchType === 'any') return `"${modifiers.join('|')}"`
  return modifiers.map((e) => `"${e}"`).join(' ')
}
