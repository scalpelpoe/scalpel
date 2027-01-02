import { isUnique, type ItemRef, own } from '../mod-pools/resolve'
import type { ModTiers, PackedLadder } from './types'

export interface Tier {
  tier: number
  name: string
  ilvl: number
  min: number
  max: number
  text: string
}

export interface TierSection {
  affix: 'prefix' | 'suffix'
  with: string | null
  source: string | null
  tiers: Tier[]
}

/** `label` is null when a base is selected. */
export interface TierGroup {
  label: string | null
  sections: TierSection[]
}

export type StatTiersReply =
  | { status: 'tiers'; groups: TierGroup[] }
  | { status: 'none' } // no tiers for this stat
  | { status: 'unique' }
  | { status: 'unavailable' } // no data file, or a base or category it doesn't know

/** The site sections whose stats come from prefixes and suffixes. */
const SECTIONS = ['explicit', 'fractured']

/** What is worked out from one data file, on first use and kept for as long as that file is in use. */
interface Derived {
  /** Stat -> its place in `data.stats`, which is its key in a set. */
  stats: Map<string, string>
  /** Leaf category -> set -> the bases of that category with that set. Many bases share one. */
  types: Map<string, Map<number, string[]>>
}

const derived = new WeakMap<ModTiers, Derived>()

function derivedFrom(data: ModTiers): Derived {
  let out = derived.get(data)
  if (out) return out
  const types: Derived['types'] = new Map()
  for (const [base, [leaf, set]] of Object.entries(data.bases)) {
    if (leaf === null) continue
    let sets = types.get(leaf)
    if (!sets) types.set(leaf, (sets = new Map()))
    const bases = sets.get(set)
    if (bases) bases.push(base)
    else sets.set(set, [base])
  }
  out = { stats: new Map(data.stats.map((stat, at) => [stat, String(at)])), types }
  derived.set(data, out)
  return out
}

/** The stat's key in the sets. A set only has numbers as keys, so no key of the prototype gets through. */
function statKey(data: ModTiers, statId: string): string | undefined {
  const dot = statId.indexOf('.')
  if (!SECTIONS.includes(statId.slice(0, dot))) return undefined
  return derivedFrom(data).stats.get(statId.slice(dot + 1))
}

const laddersIn = (data: ModTiers, set: number, stat: string | undefined): number[] =>
  stat === undefined ? [] : (own(data.sets[set], stat) ?? [])

/** The lists of tiers that a stat has on a base. */
export const laddersOf = (data: ModTiers, base: string, statId: string): Tier[][] => {
  const known = own(data.bases, base)
  return known ? laddersIn(data, known[1], statKey(data, statId)).map((at) => section(data.ladders[at]).tiers) : []
}

/** Whether the best tier has the lowest numbers, as with "-32% to Attribute Requirements". */
export const isLowBest = (tiers: Tier[]): boolean => tiers[0].min < tiers[tiers.length - 1].min

function section({ affix, with: other, source, tiers }: PackedLadder): TierSection {
  return {
    affix: affix === 'p' ? 'prefix' : 'suffix',
    with: other ?? null,
    source: source ?? null,
    tiers: tiers.map(([tier, name, ilvl, min, max, text]) => ({ tier, name, ilvl, min, max, text })),
  }
}

/** Ladders that a type has two of can't be told apart by the type's name. */
const kindOf = ({ affix, with: other, source }: PackedLadder): string => JSON.stringify([affix, other, source])

/** Plain, then hybrids, then those with a source. */
const rankOf = ({ with: other, source }: PackedLadder): number => (source ? 2 : other ? 1 : 0)

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const nameBases = (bases: string[]): string =>
  bases.length <= 2 ? bases.join(', ') : `${bases[0]} and ${bases.length - 1} more`

interface Members {
  /** Types that their label names whole. */
  types: string[]
  /** The bases of each type that has to be named by them. */
  parts: string[][]
  /** How many bases have the ladder. */
  count: number
}

/** One group per ladder of the stat, over the bases of these leaf categories. */
function ladderGroups(data: ModTiers, leaves: Iterable<string>, stat: string): TierGroup[] {
  const { types } = derivedFrom(data)
  const found = new Map<number, Members>()

  for (const leaf of leaves) {
    const ofType = new Map<number, string[][]>()
    for (const [set, bases] of types.get(leaf) ?? []) {
      for (const at of laddersIn(data, set, stat)) {
        const lists = ofType.get(at)
        if (lists) lists.push(bases)
        else ofType.set(at, [bases])
      }
    }

    const kinds = new Map<string, number>()
    for (const at of ofType.keys()) {
      const kind = kindOf(data.ladders[at])
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
    }

    const label = own(data.categories, leaf)?.label ?? leaf
    for (const [at, lists] of ofType) {
      let members = found.get(at)
      if (!members) found.set(at, (members = { types: [], parts: [], count: 0 }))
      const bases = lists.flat()
      members.count += bases.length
      if (kinds.get(kindOf(data.ladders[at])) === 1) members.types.push(label)
      else members.parts.push(bases.sort(byText))
    }
  }

  return [...found]
    .map(([at, { types, parts, count }]) => {
      parts.sort((a, b) => b.length - a.length || byText(a[0], b[0]))
      return {
        rank: rankOf(data.ladders[at]),
        count,
        label: [...types.sort(byText), ...parts.map(nameBases)].join(', '),
        ladder: data.ladders[at],
      }
    })
    .sort((a, b) => a.rank - b.rank || b.count - a.count || byText(a.label, b.label))
    .map(({ label, ladder }) => ({ label, sections: [section(ladder)] }))
}

/** Several lists of the same item types are as sure as those of a base, so they are one group too. */
function mergeSame(groups: TierGroup[]): TierGroup[] {
  if (!groups.length || groups.some(({ label }) => label !== groups[0].label)) return groups
  return [{ label: groups[0].label, sections: groups.flatMap(({ sections }) => sections) }]
}

const reply = (groups: TierGroup[]): StatTiersReply =>
  groups.length ? { status: 'tiers', groups } : { status: 'none' }

/** The tiers of a stat on the item of a search: its base, else every type of its category, else every type. */
export function resolveStatTiers(data: ModTiers, statId: string, item: ItemRef): StatTiersReply {
  const { name, type, category, rarity } = item
  if (name || isUnique(rarity)) return { status: 'unique' }

  if (type) {
    const base = own(data.bases, type)
    if (!base) return { status: 'unavailable' }
    const sections = laddersIn(data, base[1], statKey(data, statId)).map((at) => section(data.ladders[at]))
    return reply(sections.length ? [{ label: null, sections }] : [])
  }

  const { types } = derivedFrom(data)
  let leaves = [...types.keys()]
  if (category) {
    const known = own(data.categories, category)
    if (!known) return { status: 'unavailable' }
    leaves = known.leaves.filter((leaf) => types.has(leaf))
  }
  const stat = statKey(data, statId)
  return reply(stat === undefined ? [] : mergeSame(ladderGroups(data, leaves, stat)))
}
