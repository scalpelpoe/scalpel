import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => '') } }))

import type { FilterFile } from '@shared/types'
import { checkRemovable } from '@shared/filter-removal'
import { compactIntents } from './intent-recorder'
import { replayIntents } from './intent-replay'
import type { Intent } from './intents'
import { parseFilterFile } from './parser'
import { addBaseTypeToTier, moveBaseTypeBetweenTiers, removeBaseTypeFromTiers } from './writer'

/**
 * Edits are made to the file twice: once by the live writer, and again by
 * replaying the compacted log over the online version. When the online version
 * has not changed, both must give the same filter, whatever the edits were.
 */

const BASES = ['Chaos Orb', 'Divine Orb']
const FAMILIES = ['currency', 'currency->stackedsix', 'leveling']
const TIERS = ['t1', 't2', 't3']

/** Seeded, so a failure names a case that can be run again. */
function rng(seed: number): (n: number) => number {
  let s = seed >>> 0
  return (n) => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % n
  }
}

/** Every rule keeps a filler base, so no edit runs into the last-base guard. */
function randomFilter(rand: (n: number) => number): string {
  const rules = [`Show\n\tStackSize >= 5\n\tBaseType == "Filler U" ${rand(2) ? '"Chaos Orb"' : ''}`.trimEnd()]
  for (const family of FAMILIES) {
    for (const tier of TIERS) {
      const named = BASES.filter(() => rand(3) === 0).map((b) => ` "${b}"`)
      rules.push(`Show # $type->${family} $tier->${tier}\n\tBaseType == "Filler ${family} ${tier}"${named.join('')}`)
    }
  }
  return `${rules.join('\n\n')}\n`
}

const names = (f: FilterFile, i: number, base: string): boolean =>
  f.blocks[i].conditions.some((c) => c.type === 'BaseType' && c.values.includes(base))

const listing = (f: FilterFile): string[] =>
  f.blocks.map((b) => {
    const tag = b.tierTag ? `${b.tierTag.typePath}/${b.tierTag.tier}` : 'untagged'
    const values = b.conditions.filter((c) => c.type === 'BaseType').flatMap((c) => c.values)
    return `${tag}: ${values.sort().join(', ')}`
  })

function runCase(seed: number, dir: string): void {
  const rand = rng(seed)
  const upstream = randomFilter(rand)
  const path = join(dir, 'live.filter')
  writeFileSync(path, upstream, 'utf-8')
  const load = (): FilterFile => parseFilterFile(path, readFileSync(path, 'utf-8'))

  let live = load()
  let log: Intent[] = []
  let clock = 0
  const steps: string[] = []
  const record = (type: Intent['type'], at: number, payload: Intent['payload']): void => {
    const { typePath, tier } = live.blocks[at].tierTag!
    log = compactIntents([...log, { type, target: { typePath, tier }, payload, timestamp: ++clock }])
  }

  for (let step = 0; step < 7; step++) {
    const base = BASES[rand(BASES.length)]
    const tagged = live.blocks.map((_, i) => i).filter((i) => live.blocks[i].tierTag)
    const holding = tagged.filter((i) => names(live, i, base) && checkRemovable(live.blocks[i], base).removable)
    const free = tagged.filter((i) => !names(live, i, base))
    const flag = (i: number): { alreadyNamed?: true } => (names(live, i, base) ? { alreadyNamed: true } : {})
    const label = (i: number): string => `${live.blocks[i].tierTag!.typePath}/${live.blocks[i].tierTag!.tier}`
    const op = rand(10)

    if (op < 7 && holding.length > 0) {
      const from = holding[rand(holding.length)]
      // Often a tier that names the base already: the move then only strips the source.
      const targets = tagged.filter((i) => i !== from)
      const to = targets[rand(targets.length)]
      const tag = live.blocks[from].tierTag!
      steps.push(`move ${base}: ${label(from)} -> ${label(to)}`)
      record('move-basetype', to, { value: base, fromTier: tag.tier, fromTypePath: tag.typePath, ...flag(to) })
      moveBaseTypeBetweenTiers(live, base, from, to)
    } else if (op === 7 && holding.length > 0) {
      const targets = holding.filter(() => rand(2) === 0)
      steps.push(`remove ${base}: ${targets.map(label).join(', ')}`)
      for (const i of targets) record('remove-basetype', i, { value: base })
      removeBaseTypeFromTiers(live, base, targets)
    } else if (op === 8 && holding.length > 0 && free.length > 0) {
      const to = free[rand(free.length)]
      steps.push(`hide ${base}: ${holding.map(label).join(', ')} -> ${label(to)}`)
      for (const i of holding) record('remove-basetype', i, { value: base })
      record('add-basetype', to, { value: base })
      addBaseTypeToTier(live, base, to)
      removeBaseTypeFromTiers(live, base, holding)
    } else if (op === 9) {
      const to = tagged[rand(tagged.length)]
      steps.push(`add ${base}: ${label(to)}`)
      record('add-basetype', to, { value: base, fromTier: 'catch-all', ...flag(to) })
      addBaseTypeToTier(live, base, to)
    } else continue

    live = load()
    const replayed = replayIntents(upstream, path, { filterName: 't', intents: log }, { forceApply: true })
    const context = `seed ${seed}\n${steps.join('\n')}\nlog ${JSON.stringify(log)}`
    expect(listing(replayed.filter), context).toEqual(listing(live))
    expect(replayed.conflicts, context).toEqual([])
  }
}

describe('replaying the log rebuilds the edited filter', () => {
  it('holds for random edits to bases that several rules name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'journey-prop-'))
    for (let seed = 1; seed <= 400; seed++) runCase(seed, dir)
  }, 60_000)
})
