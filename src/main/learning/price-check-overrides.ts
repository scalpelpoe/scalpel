// src/main/learning/price-check-overrides.ts
import {
  entryAtScope,
  type OverrideScope,
  type OverrideScopeKind,
  type OverrideTarget,
  type PriceCheckOverride,
  sameOverride,
} from '@shared/price-check-overrides'

export interface PriceCheckOverridePersistence {
  load(): unknown
  save(entries: PriceCheckOverride[]): void
}

export const OVERRIDE_SCOPE_KINDS: readonly OverrideScopeKind[] = ['unique', 'base', 'class', 'all']

const MAX_TEXT = 200

/** A clean copy of a value from disk or IPC, or null if it isn't a valid override. */
export function parseOverride(raw: unknown): PriceCheckOverride | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { scope, value, id, option, enabled, text } = raw as Record<string, unknown>
  const kind = OVERRIDE_SCOPE_KINDS.find((k) => k === scope)
  if (!kind || typeof value !== 'string' || typeof id !== 'string' || typeof enabled !== 'boolean') return null
  if (option !== undefined && typeof option !== 'string' && typeof option !== 'number') return null
  if (text !== undefined && typeof text !== 'string') return null
  return {
    scope: kind,
    value,
    id,
    enabled,
    ...(option === undefined ? {} : { option }),
    ...(text === undefined ? {} : { text }),
  }
}

/** The "tick this by default" choices a player saved from the price check menu. They beat
 *  learned decisions and apply in every adaptive mode. */
export class PriceCheckOverrideStore {
  private entries: PriceCheckOverride[]

  constructor(private readonly persistence: PriceCheckOverridePersistence) {
    const raw = persistence.load()
    this.entries = Array.isArray(raw) ? raw.flatMap((e) => parseOverride(e) ?? []) : []
  }

  all(): PriceCheckOverride[] {
    return [...this.entries]
  }

  forScopes(scopes: OverrideScope[]): PriceCheckOverride[] {
    return this.entries.filter((e) => scopes.some((s) => s.kind === e.scope && s.value === e.value))
  }

  /** Saves a choice made in the price check. The newest is last, which the settings list sorts by. */
  set(entry: PriceCheckOverride): void {
    const next = entry.text === undefined ? entry : { ...entry, text: entry.text.slice(0, MAX_TEXT) }
    this.entries = [...this.entries.filter((e) => !sameOverride(e, next)), next]
    this.persist()
  }

  /** Flips a saved entry where it stands. Does nothing if it has been removed. */
  update(entry: PriceCheckOverride): void {
    if (!this.entries.some((e) => sameOverride(e, entry))) return
    this.entries = this.entries.map((e) => (sameOverride(e, entry) ? { ...e, enabled: entry.enabled } : e))
    this.persist()
  }

  remove(entries: PriceCheckOverride[]): void {
    const kept = this.entries.filter((e) => !entries.some((gone) => sameOverride(e, gone)))
    if (kept.length === this.entries.length) return
    this.entries = kept
    this.persist()
  }

  clearScope(scope: OverrideScope, target: OverrideTarget): void {
    const entry = entryAtScope(this.entries, scope, target)
    if (entry) this.remove([entry])
  }

  private persist(): void {
    this.persistence.save(this.entries)
  }
}

const RARITY_RANK = ['Normal', 'Magic', 'Rare']

/** Converts the old pins, keyed `u|name` or `rarity|itemClass` then chip id. Pins from several
 *  rarities of one class merge, and Rare wins, then Magic, then Normal, then anything else. */
export function migratePins(old: Record<string, Record<string, boolean>>): PriceCheckOverride[] {
  const rank = (key: string): number => RARITY_RANK.indexOf(key.split('|', 1)[0])
  // Weakest first, so a stronger rarity overwrites it.
  const keys = Object.keys(old ?? {}).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const out = new Map<string, PriceCheckOverride>()
  for (const key of keys) {
    const split = key.indexOf('|')
    const value = key.slice(split + 1)
    if (split < 1 || !value) continue
    const scope = key.slice(0, split) === 'u' ? 'unique' : 'class'
    for (const [id, enabled] of Object.entries(old[key] ?? {})) {
      if (typeof enabled !== 'boolean') continue
      out.set(JSON.stringify([scope, value, id]), { scope, value, id, enabled })
    }
  }
  return [...out.values()]
}
