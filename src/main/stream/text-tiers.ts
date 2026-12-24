import type { ModLine, SnapshotItem } from '@scalpel/stream-contract'
import type { StreamTierDataset, TierDataset } from '@shared/data/tiers/types'
import { stripTradeTokens } from '@shared/game-text'
import type { NinjaItemData } from './sources/ninja-types'
import { ABYSS_ID, badge, type CompactMod, catalystQuality, type ModTierMatch, toMatch } from './tiers'

/** Tier badges for items that come without mod ids (GGG's own character data).
 *
 *  A line's text alone can be ambiguous: "+132 to maximum Life" is one life mod, or a
 *  smaller one plus the life half of a hybrid. So this finds every set of mods that
 *  could print the item's lines within its prefix and suffix limits, and badges a line
 *  only when all of those sets give it the same single tier.
 *
 *  - Mods of one kind (plain, fractured, desecrated) add up into one line per stat;
 *    different kinds print separately.
 *  - Crafted lines are left alone: they mix ordinary affixes with Essence and Alloy
 *    mods, which have no tier and which the text can't tell apart.
 *  - Sanctifying changes values after they roll, so those items get the closest tier,
 *    marked as an estimate ("~P3"). So do corrupted ones showing a value no tier can give. */

interface Span {
  lo: number
  hi: number
}

/** One printed line of a mod: its wording with "#" for numbers, and each number's range. */
interface Template {
  words: string
  spans: Span[]
}

interface Candidate {
  group: string
  match: ModTierMatch
  templates: Template[]
}

interface Line {
  line: ModLine
  words: string
  numbers: number[]
  /** Half of the last printed digit, for values the game rounds ("33.3"). */
  slack: number
  /** Catalyst quality that may have scaled this line; 0 when it can't have. */
  quality: number
  /** How far the value may have moved after it rolled, as a fraction; 0 normally. */
  shift: number
}

/** A candidate placed on an item: which lines it adds to, and by how much. */
interface Option {
  group: string
  match: ModTierMatch
  parts: Map<number, Span[]>
}

interface Component {
  lines: number[]
  options: Option[]
}

interface Outcome {
  /** Per line, the single tier each solution gave it; null where a solution summed several mods. */
  found: Map<number, Array<ModTierMatch | null>>
  minPrefixes: number
  minSuffixes: number
  /** The solution closest to the printed values, for estimates. */
  best: { cost: number; chosen: Option[] }
}

/** Past this many search steps an item is too ambiguous to be worth more time. */
const MAX_STEPS = 50_000

/** How far a sanctified or altered value may sit from its tier and still be matched to it. */
const MAX_SHIFT = 0.25

const RANGE_OR_NUMBER = /\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)|\d+(?:\.\d+)?/g

function toTemplate(text: string): Template {
  const spans: Span[] = []
  const words = stripTradeTokens(text).replace(RANGE_OR_NUMBER, (all, a?: string, b?: string) => {
    const [x, y] = a !== undefined && b !== undefined ? [Number(a), Number(b)] : [Number(all), Number(all)]
    spans.push({ lo: Math.min(x, y), hi: Math.max(x, y) })
    return '#'
  })
  return { words: words.trim().toLowerCase(), spans }
}

const templateCache = new WeakMap<CompactMod, Template[]>()

function templatesOf(mod: CompactMod): Template[] {
  let templates = templateCache.get(mod)
  if (!templates) {
    templates = mod.t.split('\n').map(toTemplate)
    templateCache.set(mod, templates)
  }
  return templates
}

function ladderCandidates(group: string, ladder: number[], mods: CompactMod[]): Candidate[] {
  const named = ladder.map((i) => mods[i]).filter((m) => m.n)
  return named.map((mod, i) => ({ group, match: toMatch(mod, named.length - i), templates: templatesOf(mod) }))
}

function poolCandidates(
  data: Pick<StreamTierDataset, 'bases' | 'pools'> & { mods: CompactMod[] },
  baseType: string,
): Candidate[] {
  const pool = data.pools[data.bases[baseType]]
  return pool ? Object.entries(pool).flatMap(([group, ladder]) => ladderCandidates(group, ladder, data.mods)) : []
}

/** Rune influence ladders, and the abyss lord mods, which always show as tier 1. */
function familyCandidates(stream: StreamTierDataset): { influence: Candidate[]; abyss: Candidate[] } {
  const influence: Candidate[] = []
  const abyss: Candidate[] = []
  for (const [family, ladder] of Object.entries(stream.families)) {
    if (!ABYSS_ID.test(family)) influence.push(...ladderCandidates(family, ladder, stream.mods))
    else {
      for (const i of ladder) {
        const mod = stream.mods[i]
        if (mod.a) abyss.push({ group: family, match: toMatch(mod, 1), templates: templatesOf(mod) })
      }
    }
  }
  return { influence, abyss }
}

const familyCache = new WeakMap<StreamTierDataset, ReturnType<typeof familyCandidates>>()

function familiesOf(stream: StreamTierDataset): ReturnType<typeof familyCandidates> {
  let families = familyCache.get(stream)
  if (!families) {
    families = familyCandidates(stream)
    familyCache.set(stream, families)
  }
  return families
}

/** What a catalyst scales, from "Quality (Attack Modifiers)". */
function qualityKind(raw: NinjaItemData): string {
  const names = raw.properties.map((p) => stripTradeTokens(p.name).trim())
  return (
    names
      .map((n) => /^Quality \((.+) Modifiers\)$/.exec(n)?.[1])
      .find(Boolean)
      ?.toLowerCase() ?? ''
  )
}

/** False only where the wording proves the catalyst can't touch the line. */
function canScale(words: string, kind: string): boolean {
  if (/^\+# to (strength|dexterity|intelligence|all attributes)$/.test(words)) return kind.startsWith('attribute')
  const element = /^\+#% to (fire|cold|lightning|chaos) resistance$/.exec(words)?.[1]
  return !element || [element, 'elemental', 'resistance'].some((k) => kind.startsWith(k))
}

function toLine(line: ModLine, quality = 0, kind = '', shift = 0): Line {
  const { words, spans } = toTemplate(line.text)
  const decimals = Math.max(0, ...(line.text.match(/\.\d+/g) ?? []).map((d) => d.length - 1))
  return {
    line,
    words,
    numbers: spans.map((s) => s.lo),
    slack: decimals > 0 ? 0.5 / 10 ** decimals : 0,
    quality: canScale(words, kind) ? quality : 0,
    shift,
  }
}

/** True when the summed ranges can print the line's numbers. Catalyst quality scales
 *  only some mods, so a value may be the roll itself or the scaled roll. */
function canPrint(spans: Span[], line: Line): boolean {
  const { quality, shift } = line
  const scale = 1 + quality / 100
  return spans.every(({ lo, hi }, i) => {
    const v = line.numbers[i]
    if (v >= lo * (1 - shift) - line.slack && v <= hi * (1 + shift) + line.slack) return true
    return quality > 0 && v >= Math.floor(lo * scale) && v <= Math.ceil(hi * scale)
  })
}

/** Still small enough that adding more mods could reach the line's numbers. */
function canGrow(spans: Span[], line: Line): boolean {
  const { quality, shift } = line
  const scale = 1 + quality / 100
  return spans.every(
    ({ lo }, i) =>
      Math.floor(lo * (1 - shift)) <= Math.ceil(line.numbers[i]) || (quality > 0 && lo * scale <= line.numbers[i] + 1),
  )
}

function addSpans(a: Span[] | undefined, b: Span[]): Span[] {
  return a ? a.map((s, i) => ({ lo: s.lo + b[i].lo, hi: s.hi + b[i].hi })) : b
}

/** The ways a candidate fits on one kind of lines: every line it prints must be there. */
function place(candidate: Candidate, lines: Line[]): Option | null {
  const parts = new Map<number, Span[]>()
  for (const template of candidate.templates) {
    const at = lines.findIndex((l) => l.words === template.words)
    if (at === -1 || parts.has(at) || !canGrow(template.spans, lines[at])) return null
    parts.set(at, template.spans)
  }
  return { group: candidate.group, match: candidate.match, parts }
}

/** Lines that share a possible mod must be solved together; the rest are independent. */
function components(options: Option[]): Component[] {
  let result: Component[] = []
  for (const option of options) {
    const lines = [...option.parts.keys()]
    const touching = result.filter((c) => c.lines.some((l) => lines.includes(l)))
    result = result.filter((c) => !touching.includes(c))
    result.push({
      lines: [...new Set([...touching.flatMap((c) => c.lines), ...lines])],
      options: [...touching.flatMap((c) => c.options), option],
    })
  }
  return result
}

/** How badly a set of mods explains the lines: distance outside the ranges first, then the
 *  number of mods, then distance from the middle of the ranges. */
function costOf(chosen: Option[], indexes: number[], lines: Line[]): number {
  let cost = 0.1 * chosen.length
  for (const at of indexes) {
    const spans = chosen.reduce<Span[] | undefined>((sum, o) => {
      const part = o.parts.get(at)
      return part ? addSpans(sum, part) : sum
    }, undefined)
    for (const [i, { lo, hi }] of (spans ?? []).entries()) {
      const v = lines[at].numbers[i]
      const middle = (lo + hi) / 2 || 1
      cost += (Math.max(0, lo - v, v - hi) + 0.01 * Math.abs(v - middle)) / middle
    }
  }
  return cost
}

/** Every way to explain a component's lines, or null when there is none (or too many to check). */
function solve(
  { lines: indexes, options }: Component,
  lines: Line[],
  limits: { prefix: number; suffix: number },
): Outcome | null {
  const outcome: Outcome = {
    found: new Map(),
    minPrefixes: Number.POSITIVE_INFINITY,
    minSuffixes: Number.POSITIVE_INFINITY,
    best: { cost: Number.POSITIVE_INFINITY, chosen: [] },
  }
  let steps = 0

  const record = (chosen: Option[]): void => {
    const prefixes = chosen.filter((o) => o.match.affix === 'prefix').length
    outcome.minPrefixes = Math.min(outcome.minPrefixes, prefixes)
    outcome.minSuffixes = Math.min(outcome.minSuffixes, chosen.length - prefixes)
    const cost = costOf(chosen, indexes, lines)
    if (cost < outcome.best.cost) outcome.best = { cost, chosen }
    for (const at of indexes) {
      const on = chosen.filter((o) => o.parts.has(at))
      const list = outcome.found.get(at) ?? []
      list.push(on.length === 1 ? on[0].match : null)
      outcome.found.set(at, list)
    }
  }

  /** Settle `indexes[depth]` by adding options from `from` on, then move to the next line. */
  const walk = (depth: number, from: number, chosen: Option[], sums: Map<number, Span[]>): boolean => {
    if (++steps > MAX_STEPS) return false
    if (depth === indexes.length) {
      record(chosen)
      return true
    }
    const at = indexes[depth]
    const sum = sums.get(at)
    if (sum && canPrint(sum, lines[at]) && !walk(depth + 1, 0, chosen, sums)) return false
    for (let i = from; i < options.length; i++) {
      const option = options[i]
      if (!option.parts.has(at)) continue
      if (indexes.slice(0, depth).some((settled) => option.parts.has(settled))) continue
      if (chosen.some((o) => o.group === option.group)) continue
      const affix = option.match.affix
      if (chosen.filter((o) => o.match.affix === affix).length >= limits[affix]) continue
      const next = new Map(sums)
      let fits = true
      for (const [line, spans] of option.parts) {
        const total = addSpans(next.get(line), spans)
        if (!canGrow(total, lines[line])) {
          fits = false
          break
        }
        next.set(line, total)
      }
      if (fits && !walk(depth, i + 1, [...chosen, option], next)) return false
    }
    return true
  }

  return walk(0, 0, [], new Map()) && outcome.found.size > 0 ? outcome : null
}

const RARITY_LIMIT: Partial<Record<SnapshotItem['rarity'], number>> = { magic: 1, rare: 3 }

/** Some bases change how many affixes fit ("+1 Prefix Modifier allowed"). */
function affixLimits(item: SnapshotItem): { prefix: number; suffix: number } | null {
  const base = RARITY_LIMIT[item.rarity]
  if (base === undefined) return null
  const limits = { prefix: base, suffix: base }
  for (const { text } of item.sections.filter((s) => s.kind !== 'explicit').flatMap((s) => s.lines)) {
    const m = /^([+-]\d+) (Prefix|Suffix) Modifiers? allowed$/i.exec(text)
    if (m) limits[m[2].toLowerCase() as 'prefix' | 'suffix'] += Number(m[1])
  }
  return limits
}

/** Add tier badges to an item's explicit lines from their text alone, in place. */
export function applyTextTiers(
  item: SnapshotItem,
  raw: NinjaItemData,
  data: TierDataset,
  stream: StreamTierDataset | null = null,
): void {
  const limits = affixLimits(item)
  if (!limits) return
  const pool = poolCandidates(data, item.baseType)
  const candidates = pool.length > 0 || !stream ? pool : poolCandidates(stream, item.baseType)
  if (candidates.length === 0) return
  const families = stream ? familiesOf(stream) : { influence: [], abyss: [] }
  const quality = catalystQuality(raw)
  const scaled = qualityKind(raw)
  const explicit = item.sections.filter((s) => s.kind === 'explicit').flatMap((s) => s.lines)

  const kinds = [
    explicit.filter((l) => !l.crafted && !l.desecrated && !l.fractured),
    explicit.filter((l) => l.fractured),
    explicit.filter((l) => l.desecrated),
  ]
  const wordings = new Set(candidates.flatMap((c) => c.templates.map((t) => t.words)))
  const split = (shift: number, influence: Candidate[]): Array<{ component: Component; lines: Line[] }> =>
    kinds.flatMap((kind, k) => {
      const lines = kind.map((l) => toLine(l, quality, scaled, shift))
      const possible = [...candidates, ...influence, ...(k === 2 ? families.abyss : [])]
      const options = possible.flatMap((c) => place(c, lines) ?? [])
      return components(options).map((component) => ({ component, lines }))
    })
  const estimate = (): void => {
    // The base's own mods are far likelier than an influence with the same wording.
    const influence = families.influence.filter((c) => !c.templates.some((t) => wordings.has(t.words)))
    for (const { component, lines } of split(MAX_SHIFT, influence)) {
      const chosen = solve(component, lines, limits)?.best.chosen ?? []
      for (const at of component.lines) {
        const on = chosen.filter((o) => o.parts.has(at))
        if (on.length === 1) badge(lines[at].line, { ...on[0].match, label: `~${on[0].match.label}` }, true)
      }
    }
  }
  if (item.flags.sanctified) {
    estimate()
    return
  }
  const parts = split(0, families.influence)

  // Affixes the rest of the item must be using leave fewer for each part.
  const first = parts.map((p) => solve(p.component, p.lines, limits))
  if (item.flags.corrupted) {
    const solved = new Set(parts.flatMap((p, i) => (first[i] ? p.component.lines.map((at) => p.lines[at].line) : [])))
    const altered = kinds.flat().some((line) => !solved.has(line) && wordings.has(toLine(line).words))
    if (altered) {
      estimate()
      return
    }
  }
  const used = (key: 'minPrefixes' | 'minSuffixes'): number => first.reduce((n, o) => n + (o?.[key] ?? 0), 0)
  const prefixes = used('minPrefixes')
  const suffixes = used('minSuffixes')
  for (const [i, { component, lines }] of parts.entries()) {
    const alone = first[i]
    if (!alone) continue
    const left = {
      prefix: limits.prefix - (prefixes - alone.minPrefixes),
      suffix: limits.suffix - (suffixes - alone.minSuffixes),
    }
    const outcome = solve(component, lines, left)
    for (const [at, matches] of outcome?.found ?? []) {
      const [match] = matches
      if (!match || matches.some((m) => m?.label !== match.label)) continue
      const sameRange = matches.every((m) => m?.range?.min === match.range?.min && m?.range?.max === match.range?.max)
      badge(lines[at].line, match, sameRange)
    }
  }
}
