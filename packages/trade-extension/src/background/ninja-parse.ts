import type { Game } from '../site/location'

/**
 * Pure poe.ninja response parsers for the extension. Scalpel's own parsers in
 * src/main/trade/prices*.ts mutate module-level maps and sit beside Electron
 * `net`, so they are not reusable here.
 *
 * Both parsers return { chaosPerDivine, chaosValue } where the unit is the
 * game's base currency: chaos for PoE1, exalted for PoE2. `chaosValue` is keyed
 * by the trade-site currency id a listing price uses.
 */
export interface ParsedRates {
  chaosPerDivine: number
  chaosValue: Record<string, number>
}

/** Trade-site currency id -> poe.ninja PoE1 currency line name. Ids come from
 *  src/shared/trade-price-options.ts (the PoE1 buyout list). */
const POE1_ID_TO_NAME: Record<string, string> = {
  chaos: 'Chaos Orb',
  divine: 'Divine Orb',
  exalted: 'Exalted Orb',
  alch: 'Orb of Alchemy',
  alt: 'Orb of Alteration',
  blessed: 'Blessed Orb',
  chance: 'Orb of Chance',
  chrome: 'Chromatic Orb',
  fusing: 'Orb of Fusing',
  gcp: "Gemcutter's Prism",
  jewellers: "Jeweller's Orb",
  mirror: 'Mirror of Kalandra',
  regal: 'Regal Orb',
  regret: 'Orb of Regret',
  scour: 'Orb of Scouring',
  vaal: 'Vaal Orb',
}

const isPositive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

export function parsePoe1Dense(resp: unknown): ParsedRates | null {
  const overviews = asRecord(resp)?.currencyOverviews
  if (!Array.isArray(overviews)) return null
  const byName = new Map<string, number>()
  for (const ov of overviews) {
    const rec = asRecord(ov)
    if (rec?.type !== 'Currency' || !Array.isArray(rec.lines)) continue
    for (const line of rec.lines) {
      const l = asRecord(line)
      if (l && typeof l.name === 'string' && isPositive(l.chaos)) byName.set(l.name, l.chaos)
    }
  }
  const chaosPerDivine = byName.get('Divine Orb')
  if (!isPositive(chaosPerDivine)) return null
  // Chaos is the unit and ninja may omit its own line.
  byName.set('Chaos Orb', 1)
  const chaosValue: Record<string, number> = Object.create(null)
  for (const [id, name] of Object.entries(POE1_ID_TO_NAME)) {
    const v = byName.get(name)
    if (v !== undefined) chaosValue[id] = v
  }
  return { chaosPerDivine, chaosValue }
}

/**
 * PoE2 exchange response (`type=Currency`). `core.primary` is the currency every
 * `primaryValue` is denominated in (exalted at time of writing, divine in older
 * payloads) and `core.rates[X]` is units of X per 1 primary. Line ids already
 * equal trade-site ids (exalted, divine, chaos, aug, regal, ...). Output is
 * re-denominated into exalted, the PoE2 base currency.
 */
export function parsePoe2Exchange(resp: unknown): ParsedRates | null {
  const root = asRecord(resp)
  const core = asRecord(root?.core)
  if (!root || !core || typeof core.primary !== 'string') return null
  const primary = core.primary
  const rates = asRecord(core.rates) ?? {}
  // Exalted per 1 primary.
  const exaltedRate = primary === 'exalted' ? 1 : rates.exalted
  if (!isPositive(exaltedRate)) return null
  const exaltedPerPrimary: number = exaltedRate
  // Keyed by remote ids: prototype-less, so an id like "__proto__" stays a plain key.
  const chaosValue: Record<string, number> = Object.create(null)
  // Core currencies: the exchange rates are exact by definition.
  for (const item of Array.isArray(core.items) ? core.items : []) {
    const id = asRecord(item)?.id
    if (typeof id !== 'string') continue
    const perPrimary = id === primary ? 1 : rates[id]
    if (id !== primary && !isPositive(perPrimary)) continue
    const inPrimary = id === primary ? 1 : 1 / (perPrimary as number)
    chaosValue[id] = inPrimary * exaltedPerPrimary
  }
  for (const line of Array.isArray(root.lines) ? root.lines : []) {
    const l = asRecord(line)
    if (!l || typeof l.id !== 'string' || !isPositive(l.primaryValue)) continue
    if (l.id in chaosValue) continue
    chaosValue[l.id] = l.primaryValue * exaltedPerPrimary
  }
  chaosValue.exalted = 1
  const chaosPerDivine = chaosValue.divine
  if (!isPositive(chaosPerDivine)) return null
  return { chaosPerDivine, chaosValue }
}

export function parseRates(game: Game, resp: unknown): ParsedRates | null {
  return game === 'poe2' ? parsePoe2Exchange(resp) : parsePoe1Dense(resp)
}
