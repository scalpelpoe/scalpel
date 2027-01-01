import type { AdvancedMod, TimelessSearch } from '@shared/types'
import { getPoeVersion } from '@main/game-state'
import type { StatFilter } from '../../trade'

type TimelessItemInfo = {
  baseType?: string
}

// A jewel's leaders and the trade id each one's seed indexes under.
type Family = Array<{ leader: string; id: string }>

// Every leader that indexes as explicit.pseudo_timeless_jewel_<name> on PoE1 trade,
// grouped by jewel. Sourced from the live /api/trade/data/stats catalog (3.30).
// The "Any Leader" chip searches the whole family, so these tables - not the item
// text - are the source of truth: the advanced copy's "(min-max)" leader hints
// don't list every leader and aren't guaranteed to be valid trade ids.
const POE1_FAMILIES: Family[] = [
  ['Kaom', 'Rakiata', 'Kiloava', 'Akoya'], // Lethal Pride
  ['Asenath', 'Nasima', 'Balbala', 'Deshret'], // Brutal Restraint
  ['Dominus', 'Avarius', 'Maxarius', 'Venarius'], // Militant Faith
  ['Cadiro', 'Victario', 'Caspiro', 'Chitus'], // Elegant Hubris
  ['Doryani', 'Xibaqua', 'Ahuana', 'Zerphi'], // Glorious Vanity
  ['Medved', 'Vorana', 'Uhtred'], // Heroic Tragedy
  ['Amanamu', 'Ulaman', 'Kurgal', 'Tecrod'], // "Subjugating # souls in the thrall of"
  ['Zorath'], // "Binding # souls to phylacteries to sustain"
].map((leaders) => leaders.map((leader) => ({ leader, id: `explicit.pseudo_timeless_jewel_${leader.toLowerCase()}` })))

// The trade2 catalog has no pseudo_timeless_jewel_* ids. Each leader there is a flattened
// "|N" variant of one explicit stat, and the seed is its value.
const poe2Seed = (leader: string, variant: number) => ({ leader, id: `explicit.stat_3418580811|${variant}` })
const POE2_FAMILIES: Family[] = [
  [poe2Seed('Vorana', 21), poe2Seed('Medved', 22), poe2Seed('Olroth', 23)], // Heroic Tragedy
  [
    poe2Seed('Amanamu', 24),
    poe2Seed('Kulemak', 25),
    poe2Seed('Kurgal', 26),
    poe2Seed('Tecrod', 27),
    poe2Seed('Ulaman', 28),
  ], // Undying Hate
]

const byLeader = (families: Family[]): Map<string, Family> =>
  new Map(families.flatMap((family) => family.map((m) => [m.leader.toLowerCase(), family] as const)))
const POE1_BY_LEADER = byLeader(POE1_FAMILIES)
const POE2_BY_LEADER = byLeader(POE2_FAMILIES)

// Seed lines all end with the leader's name, optionally followed by the advanced
// copy's "(min-max)" hint: "...in the akhara of Nasima(Asenath-Balbala)".
const SEED_LINE = /(\d+)\D*?\b([A-Za-z]+)(?:\([^)]*\))?\s*$/

function parseSeedLine(line: string): { seed: number; leader: string; family: Family } | null {
  // Drop "(500-8000)" style range hints so the seed is the first bare number.
  const seedMatch = line.replace(/\(\d+-\d+\)/g, '').match(/\b(\d+)\b/)
  const leaderMatch = line.match(SEED_LINE)
  if (!seedMatch || !leaderMatch) return null
  const leader = leaderMatch[2].toLowerCase()
  const family = (getPoeVersion() === 2 ? POE2_BY_LEADER : POE1_BY_LEADER).get(leader)
  if (!family) return null
  return { seed: parseInt(seedMatch[1], 10), leader, family }
}

export const TIMELESS_ANY_LEADER_ID = 'timeless-any'
export const TIMELESS_ANY_SEED_ID = 'timeless-any-seed'

// Timeless jewel handling: three mutually exclusive chips - seed under any leader,
// the jewel's leader at any seed, and seed + leader
export function buildTimelessFilters(
  itemInfo: TimelessItemInfo | undefined,
  advancedMods: AdvancedMod[] | undefined,
  explicits: string[],
): StatFilter[] {
  if (itemInfo?.baseType !== 'Timeless Jewel') return []

  const candidates = [...(advancedMods ?? []).flatMap((am) => am.lines), ...explicits].filter(
    (l) => /\d/.test(l) && !/Passives in radius are Conquered/i.test(l),
  )
  let parsed: ReturnType<typeof parseSeedLine> = null
  for (const line of candidates) {
    parsed = parseSeedLine(line)
    if (parsed) break
  }
  if (!parsed) return []

  const { seed, family } = parsed
  const own = family.find((m) => m.leader.toLowerCase() === parsed.leader)!
  const ordered = [own, ...family.filter((m) => m !== own)]

  return [
    // "Any Leader" chip (default on) - uses count group with all leaders
    {
      id: TIMELESS_ANY_LEADER_ID,
      text: `${seed} Any Leader`,
      value: seed,
      min: seed,
      max: seed,
      enabled: true,
      type: 'timeless',
      timelessLeaders: ordered.map((m) => m.id),
    },
    // "Any Seed" chip (default off) - this leader, seed left open
    {
      id: TIMELESS_ANY_SEED_ID,
      text: `Any Seed ${own.leader}`,
      value: null,
      min: null,
      max: null,
      enabled: false,
      type: 'timeless',
      timelessLeaders: [own.id],
    },
    // Seed + leader chip (default off) - searches only this leader at this seed
    {
      id: own.id,
      text: `${seed} ${own.leader}`,
      value: seed,
      min: seed,
      max: seed,
      enabled: false,
      type: 'timeless',
    },
  ]
}

/**
 * Open a Timeless Jewel on the chip the tradeTimelessSearch setting picks. The chips
 * stay mutually exclusive; filters without that chip come back unchanged.
 */
export function applyTimelessSearch(filters: StatFilter[], mode: TimelessSearch): StatFilter[] {
  const picked = (f: StatFilter): boolean => {
    if (mode === 'seed') return f.id === TIMELESS_ANY_LEADER_ID
    if (mode === 'leader') return f.id === TIMELESS_ANY_SEED_ID
    return f.id !== TIMELESS_ANY_LEADER_ID && f.id !== TIMELESS_ANY_SEED_ID
  }
  if (!filters.some((f) => f.type === 'timeless' && picked(f))) return filters
  return filters.map((f) => (f.type === 'timeless' ? { ...f, enabled: picked(f) } : f))
}
