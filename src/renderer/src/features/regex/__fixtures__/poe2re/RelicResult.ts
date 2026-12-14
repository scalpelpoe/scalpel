/* Verbatim from veiset/poe.re poe2/src/pages/relic/RelicResult.ts (December 2026). Only the imports
 * and the settings type are adapted. Parity fixture - do not edit. */
import type { SelectOption } from './SelectOption'
import { selectedOptionRegex } from './SelectedOptionRegex'

function joinSelected(options: SelectOption[]): string {
  return options
    .filter((e) => e.isSelected)
    .map((e) => selectedOptionRegex(e, false))
    .join('|')
}

export function generateRelicResult(settings: {
  relic: { matchType: string; modifier: { prefixes: SelectOption[]; suffixes: SelectOption[] } }
}): string {
  const modifiers = [
    joinSelected(settings.relic.modifier.prefixes),
    joinSelected(settings.relic.modifier.suffixes),
  ].filter((e) => e !== '')

  if (modifiers.length === 0) {
    return ''
  }
  if (settings.relic.matchType === 'any') {
    return `"${modifiers.join('|')}"`
  } else {
    return modifiers.map((e) => `"${e}"`).join(' ')
  }
}
