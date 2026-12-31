// src/main/learning/override-scopes.ts
import type { OverrideScope } from '@shared/price-check-overrides'
import type { PoeItem } from '@shared/types'
import { cleanBaseTypeName } from '../trade/stat-matcher/producers/base-type'

/** The scopes a player can save an override at for this item, narrow to wide. */
export function overrideScopesFor(item: PoeItem): OverrideScope[] {
  const scopes: OverrideScope[] = []
  if (item.rarity === 'Unique') {
    // An unidentified unique has no reliable name.
    if (item.identified && item.name) scopes.push({ kind: 'unique', value: item.name })
  } else {
    const base = cleanBaseTypeName(item.baseType)
    if (base) scopes.push({ kind: 'base', value: base })
    if (item.itemClass) scopes.push({ kind: 'class', value: item.itemClass })
  }
  scopes.push({ kind: 'all', value: '' })
  return scopes
}
