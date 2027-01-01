import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { FilterBlock, FilterFile, PoeItem } from '@shared/types'

vi.mock('electron', () => ({ app: { getPath: () => require('node:os').tmpdir() } }))

import { isStackTier } from '@shared/stack-tiers'
import { getIntents, record, resetIntents } from './intent-recorder'
import { findMatchingBlocks, findStackSizeBreakpoints } from './matcher'
import { parseFilterFile } from './parser'
import {
  addStackTier,
  carryStackTiers,
  hideSmallStacks,
  listStackLooks,
  removeStackTier,
  resizeStackTier,
  setStackLook,
  settleStackTiers,
  stackLookOf,
  type StackEdit,
  withoutStyleTag,
} from './stack-tiers'
import { updateStackThresholds } from './writer'

const EXALT = 'Exalted Orb'
const CC = 'Class == "Stackable Currency"'

function block(header: string, ...body: string[]): string[] {
  return [header, ...body.map((l) => `\t${l}`), '']
}

const currency = (tier: string, header: string, bases: string, size: number): string[] =>
  block(
    `${header.startsWith('%') ? `Show # ${header}` : 'Show #'} $type->currency $tier->${tier} !${tier === 's' ? 'apex_stier' : `currency_${tier}`}`,
    CC,
    `BaseType == ${bases}`,
    `SetFontSize ${size}`,
  )

const LEVELING = block(
  'Show # $type->currency->leveling/rare $tier->t1',
  'AreaLevel <= 64',
  CC,
  'BaseType == "Regal Orb"',
  'SetFontSize 40',
)
const S = block(
  'Show # $type->currency $tier->s !apex_stier',
  'Class == "Incubators" "Stackable Currency"',
  'BaseType == "Mirror of Kalandra"',
  'SetFontSize 45',
)
const A = currency('a', '%H7', '"Divine Orb"', 44)
const B = currency('b', '%HS4', '"Regal Orb"', 42)
const C = currency('c', '', `"${EXALT}" "Thaumaturgic Flux (Level 14)" "Gemcutter's Prism"`, 38)
const HIDES = [
  ...block('Hide # $type->currency $tier->supplieslow', CC, 'BaseType == "Transmutation Shard"', 'SetFontSize 20'),
  ...block('Hide # $type->currency $tier->exhide', CC, 'BaseType == "Orb of Augmentation"', 'SetFontSize 18'),
  '#Show # # %H4 $type->currency $tier->e !currency_e',
  '#\tClass == "Stackable Currency"',
  '#\tBaseType == "Scroll of Wisdom"',
  '',
]
const SPLINTERS = [20, 8, 4].flatMap((n, i) =>
  block(
    `Show # $type->currency->splinter $tier->t${i + 1}`,
    `StackSize >= ${n}`,
    CC,
    'BaseType == "Breach Splinter"',
    `SetFontSize ${40 - i}`,
  ),
)
const REST = block('Show # $type->currency $tier->restex', CC, 'SetFontSize 25')

function fixture(sections = [LEVELING, S, A, B, C, HIDES, SPLINTERS, REST], eol = '\n'): string {
  return ['#name:Test', '', ...sections.flat()].join(eol)
}

const parse = (content: string): FilterFile => parseFilterFile('t.filter', content)

function item(baseType: string, stackSize: number): PoeItem {
  return {
    itemClass: 'Stackable Currency',
    rarity: 'Currency',
    name: '',
    baseType,
    stackSize,
    itemLevel: 80,
    areaLevel: 80,
  } as unknown as PoeItem
}

function ok(edit: StackEdit): string {
  if (!edit.ok) throw new Error(edit.error)
  return edit.content
}

const add = (content: string, baseType: string, size: number, look = 'b'): string =>
  ok(addStackTier(parse(content), { baseType, itemClass: 'Stackable Currency' }, size, look))

/** The tier that wins for this many of `baseType`. */
function winner(content: string, baseType: string, size: number): FilterBlock {
  return findMatchingBlocks(parse(content), item(baseType, size)).find((m) => m.isFirstMatch)!.block
}

const tierOf = (content: string, baseType: string, size: number): string => {
  const tag = winner(content, baseType, size).tierTag!
  return `${tag.typePath}/${tag.tier}`
}

const stacks = (content: string): FilterBlock[] => parse(content).blocks.filter(isStackTier)
const indexOfStack = (content: string, size: number): number =>
  parse(content).blocks.findIndex(
    (b) => isStackTier(b) && b.conditions.some((c) => c.type === 'StackSize' && c.values[0] === String(size)),
  )
const sizes = (content: string): string[] =>
  stacks(content).map((b) => b.conditions.find((c) => c.type === 'StackSize')!.values[0])
const action = (b: FilterBlock, type: string): string[] | undefined => b.actions.find((a) => a.type === type)?.values

describe('hiding just the small stacks', () => {
  const hide = (content: string, limit: number) => ok(hideSmallStacks(parse(content), item(EXALT, 1), limit))

  it.each([true, false])('leaves a gap and the rest of the tier intact (hide first: %s)', (first) => {
    const original = fixture(undefined, '\r\n')
    const result = first ? add(hide(original, 1), EXALT, 10) : hide(add(original, EXALT, 10), 1)
    const ranges = findStackSizeBreakpoints(parse(result), item(EXALT, 1))
    expect(ranges.map((bp) => [bp.min, bp.max, bp.activeMatch?.block.visibility])).toEqual([
      [1, 1, 'Hide'],
      [2, 9, 'Show'],
      [10, Infinity, 'Show'],
    ])
    expect(tierOf(result, EXALT, 9)).toBe('currency/c')
    expect(action(winner(result, EXALT, 10), 'SetFontSize')).toEqual(['42'])
    expect(tierOf(result, "Gemcutter's Prism", 1)).toBe('currency/c')
    expect(winner(result, 'Greater Exalted Orb', 1).visibility).toBe('Show')
    const changed = hide(result.replace('StackSize < 2', 'StackSize < 2 # keep'), 4)
    expect(changed).toContain('StackSize < 5 # keep')
    expect(stacks(changed)).toHaveLength(2)
    expect(winner(changed, EXALT, 4).visibility).toBe('Hide')
    expect(tierOf(changed, EXALT, 5)).toBe('currency/c')
    const removed = ok(removeStackTier(parse(changed), indexOfStack(changed, 5)))
    expect(removed).toBe(add(original, EXALT, 10))
  })

  it('keeps a touching upper tier independent through sync, moves and removal', () => {
    const local = add(hide(fixture(), 1), EXALT, 2)
    const next = fixture([S, B, C, REST])
    const carried = carryStackTiers(local, next)
    expect(carried.dropped).toEqual([])
    const result = settleStackTiers(carried.content)
    expect(winner(result, EXALT, 1).visibility).toBe('Hide')
    expect(action(winner(result, EXALT, 2), 'SetFontSize')).toEqual(['42'])
    expect(settleStackTiers(result)).toBe(result)
    expect(hideSmallStacks(parse(result), item(EXALT, 1), 2).ok).toBe(false)
    expect(carryStackTiers(local, fixture([S, B, REST])).dropped).toEqual([EXALT])
  })

  it('wins over an earlier shared size without changing another currency or larger stacks', () => {
    const shared = block(
      'Show # $type->currency->stack $tier->t1',
      CC,
      'StackSize >= 3',
      'BaseType == "Exalted Orb" "Regal Orb"',
    )
    const original = fixture([shared, B, C, REST])
    const result = hide(original, 5)
    expect(winner(result, EXALT, 3).visibility).toBe('Hide')
    expect(tierOf(result, EXALT, 6)).toBe('currency->stack/t1')
    expect(tierOf(result, 'Regal Orb', 3)).toBe('currency->stack/t1')
    expect(addStackTier(parse(result), item(EXALT, 1), 4, 'b').ok).toBe(false)
  })
})

describe('looks', () => {
  it('lists the tagged currency tiers in s to e order and matches a block by its tag', () => {
    const looks = listStackLooks(parse(fixture()))
    expect(looks.map((l) => [l.tier, l.styleTag])).toEqual([
      ['s', 'apex_stier'],
      ['a', 'currency_a'],
      ['b', 'currency_b'],
      ['c', 'currency_c'],
    ])
    const ours = stacks(add(fixture(), EXALT, 10))[0]
    expect(stackLookOf(ours, looks)?.tier).toBe('b')
    expect(stackLookOf(withoutStyleTag(ours), looks)).toBeUndefined()
    expect(withoutStyleTag(ours).inlineComment).toBe('%D4 $type->currency->scalpelstacks->exalted-orb $tier->t1')
  })
})

describe('addStackTier', () => {
  it('puts a size above the tier that catches the currency', () => {
    const out = add(fixture(), EXALT, 10)
    expect(tierOf(out, EXALT, 10)).toBe('currency->scalpelstacks->exalted-orb/t1')
    expect(tierOf(out, EXALT, 9)).toBe('currency/c')
    expect(out).toContain(
      [
        'Show # %D4 $type->currency->scalpelstacks->exalted-orb $tier->t1 !currency_b',
        '\tStackSize >= 10',
        '\tClass == "Stackable Currency"',
        '\tBaseType == "Exalted Orb"',
        '\tSetFontSize 42',
        '',
        'Show # $type->currency $tier->c !currency_c',
      ].join('\n'),
    )
  })

  it('leaves the marker out when the look has none, and counts the tier number up', () => {
    const out = add(add(fixture(), EXALT, 10, 'c'), EXALT, 50, 'a')
    expect(out).toContain('Show # $type->currency->scalpelstacks->exalted-orb $tier->t1 !currency_c')
    expect(out).toContain('Show # %D7 $type->currency->scalpelstacks->exalted-orb $tier->t2 !currency_a')
  })

  it('orders sizes largest first, whichever is added first', () => {
    for (const out of [add(add(fixture(), EXALT, 10), EXALT, 50), add(add(fixture(), EXALT, 50), EXALT, 10)]) {
      expect(sizes(out)).toEqual(['50', '10'])
      expect(winner(out, EXALT, 50).conditions[0].values).toEqual(['50'])
      expect(winner(out, EXALT, 49).conditions[0].values).toEqual(['10'])
      expect(tierOf(out, EXALT, 9)).toBe('currency/c')
    }
  })

  it('goes above the leveling rules', () => {
    const out = add(fixture(), 'Regal Orb', 10)
    const blocks = parse(out).blocks
    expect(blocks.findIndex(isStackTier)).toBeLessThan(
      blocks.findIndex((b) => b.tierTag?.typePath === 'currency->leveling/rare'),
    )
    expect(tierOf(out, 'Regal Orb', 10)).toBe('currency->scalpelstacks->regal-orb/t1')
  })

  it('slots between FilterBlade sizes', () => {
    const out = add(fixture(), 'Breach Splinter', 10)
    expect(tierOf(out, 'Breach Splinter', 20)).toBe('currency->splinter/t1')
    expect(tierOf(out, 'Breach Splinter', 10)).toBe('currency->scalpelstacks->breach-splinter/t1')
    expect(tierOf(out, 'Breach Splinter', 8)).toBe('currency->splinter/t2')
  })

  it('goes above the comment that belongs to the tier', () => {
    const commented = ['# Exalted tier', ...C]
    const out = add(fixture([B, commented, REST]), EXALT, 10)
    expect(out).toContain('\n\n# Exalted tier\nShow # $type->currency $tier->c !currency_c')
    expect(stacks(out)[0].leadingComment).toBeUndefined()
  })

  it('shows a currency whose own tier is hidden, or that only the catch-all matches', () => {
    const hidden = add(fixture(), 'Orb of Augmentation', 10)
    expect(winner(hidden, 'Orb of Augmentation', 10).visibility).toBe('Show')
    expect(winner(hidden, 'Orb of Augmentation', 9).visibility).toBe('Hide')
    const rest = add(fixture(), 'Orb of Chance', 10)
    expect(tierOf(rest, 'Orb of Chance', 10)).toBe('currency->scalpelstacks->orb-of-chance/t1')
    expect(tierOf(rest, 'Orb of Chance', 9)).toBe('currency/restex')
  })

  it('refuses a bad size or one already used', () => {
    const filter = parse(add(fixture(), EXALT, 10))
    const base = { baseType: EXALT, itemClass: 'Stackable Currency' }
    for (const size of [1, 2.5, Number.NaN]) {
      expect(addStackTier(filter, base, size, 'b')).toEqual({
        ok: false,
        error: 'Enter a whole number of 2 or more.',
      })
    }
    expect(addStackTier(filter, base, 10, 'b')).toEqual({
      ok: false,
      error: "There's already a rule for stacks of 10.",
    })
    expect(addStackTier(filter, { ...base, baseType: 'Breach Splinter' }, 8, 'b')).toEqual({
      ok: false,
      error: "There's already a rule for stacks of 8.",
    })
  })

  it('refuses a look the filter lacks and a filter with no rule to sit above', () => {
    const base = { baseType: EXALT, itemClass: 'Stackable Currency' }
    expect(addStackTier(parse(fixture()), base, 10, 'e').ok).toBe(false)
    expect(addStackTier(parse(fixture([A])), base, 10, 'a').ok).toBe(false)
  })

  it('spells names with apostrophes and brackets', () => {
    for (const [name, slug] of [
      ['Thaumaturgic Flux (Level 14)', 'thaumaturgic-flux-level-14'],
      ["Gemcutter's Prism", 'gemcutters-prism'],
    ]) {
      const out = add(fixture(), name, 10)
      const [ours] = stacks(out)
      expect(ours.tierTag?.typePath).toBe(`currency->scalpelstacks->${slug}`)
      expect(ours.tierTag?.typePath).not.toMatch(/\s/)
      expect(ours.conditions.find((c) => c.type === 'BaseType')?.values).toEqual([name])
      expect(tierOf(out, name, 10)).toBe(`currency->scalpelstacks->${slug}/t1`)
    }
  })
})

describe('editing a stack size', () => {
  it.each(['\n', '\r\n'])('add then remove gives back the same file (%j)', (eol) => {
    const before = fixture(undefined, eol)
    const added = add(before, EXALT, 10)
    expect(added).not.toBe(before)
    if (eol === '\r\n') expect(added.replace(/\r\n/g, '')).not.toContain('\n')
    else expect(added).not.toContain('\r')
    expect(ok(removeStackTier(parse(added), indexOfStack(added, 10)))).toBe(before)
  })

  it('resizes only its own block, even past another size', () => {
    const start = add(add(fixture(undefined, '\r\n'), EXALT, 10, 'a'), EXALT, 50)
    const out = ok(resizeStackTier(parse(start), indexOfStack(start, 10), 100))
    expect(sizes(out)).toEqual(['100', '50'])
    expect(winner(out, EXALT, 100).conditions[0].values).toEqual(['100'])
    expect(winner(out, EXALT, 99).conditions[0].values).toEqual(['50'])
    expect(tierOf(out, EXALT, 49)).toBe('currency/c')
    expect(winner(out, EXALT, 100).tierTag?.tier).toBe('t1')
    expect(action(winner(out, EXALT, 100), 'SetFontSize')).toEqual(['44'])
    expect(out.replace(/\r\n/g, '')).not.toContain('\n')
    // Moving it back restores the file exactly.
    expect(ok(resizeStackTier(parse(out), indexOfStack(out, 100), 10))).toBe(start)
  })

  it('refuses a resize onto a used size, but allows its own', () => {
    const start = add(add(fixture(), EXALT, 10), EXALT, 50)
    const index = indexOfStack(start, 10)
    expect(resizeStackTier(parse(start), index, 50).ok).toBe(false)
    expect(resizeStackTier(parse(start), index, 1).ok).toBe(false)
    expect(ok(resizeStackTier(parse(start), index, 10))).toBe(start)
  })

  it('rejects an index that is not a stack size', () => {
    const filter = parse(fixture())
    const error = { ok: false, error: 'That stack size no longer exists.' }
    expect(resizeStackTier(filter, 0, 10)).toEqual(error)
    expect(setStackLook(filter, 0, 'a')).toEqual(error)
    expect(removeStackTier(filter, 999)).toEqual(error)
  })

  it('changes look and shows a hidden size', () => {
    const start = add(fixture(), EXALT, 10, 'c').replace(/Show (# \$type->currency->scalpelstacks)/, 'Hide $1')
    expect(winner(start, EXALT, 10).visibility).toBe('Hide')
    const out = ok(setStackLook(parse(start), indexOfStack(start, 10), 'a'))
    const ours = winner(out, EXALT, 10)
    expect(ours.visibility).toBe('Show')
    expect(ours.inlineComment).toBe('%D7 $type->currency->scalpelstacks->exalted-orb $tier->t1 !currency_a')
    expect(action(ours, 'SetFontSize')).toEqual(['44'])
    expect(ours.conditions.map((c) => c.type)).toEqual(['StackSize', 'Class', 'BaseType'])
    expect(ok(removeStackTier(parse(out), indexOfStack(out, 10)))).toBe(fixture())
  })
})

describe('carryStackTiers', () => {
  const local = add(fixture(), EXALT, 10)
  const restyled = fixture().replace('SetFontSize 42', 'SetFontSize 33')

  it('carries with no other edits', () => {
    expect(carryStackTiers(local, fixture())).toEqual({ content: local, dropped: [] })
  })

  it('leaves the new version alone when there is nothing to carry', () => {
    expect(carryStackTiers(fixture(), restyled)).toEqual({ content: restyled, dropped: [] })
  })

  it('follows a restyled tier', () => {
    const { content } = carryStackTiers(local, restyled)
    expect(action(winner(content, EXALT, 10), 'SetFontSize')).toEqual(['33'])
  })

  it('keeps its style when the tier is commented out', () => {
    const commented = B.map((l) => (l ? `#${l}` : l))
    const { content } = carryStackTiers(local, fixture([LEVELING, S, A, commented, C, HIDES, SPLINTERS, REST]))
    expect(action(winner(content, EXALT, 10), 'SetFontSize')).toEqual(['42'])
    expect(winner(content, EXALT, 10).inlineComment).toContain('!currency_b')
  })

  it('keeps a style whose tag was removed', () => {
    const custom = local.replace(' !currency_b\n\tStackSize', '\n\tStackSize')
    const { content } = carryStackTiers(custom, restyled)
    expect(action(winner(content, EXALT, 10), 'SetFontSize')).toEqual(['42'])
    expect(winner(content, EXALT, 10).inlineComment).not.toContain('!')
  })

  it('keeps Hide', () => {
    const hidden = local.replace(/Show (# %D4 \$type->currency->scalpelstacks)/, 'Hide $1')
    const { content } = carryStackTiers(hidden, restyled)
    expect(winner(content, EXALT, 10).visibility).toBe('Hide')
    expect(action(winner(content, EXALT, 10), 'SetFontSize')).toEqual(['33'])
  })

  it('reports dropped when the base is gone, once', () => {
    const two = add(local, EXALT, 50)
    const { content, dropped } = carryStackTiers(two, fixture().replace(`"${EXALT}" `, ''))
    expect(dropped).toEqual([EXALT])
    expect(stacks(content)).toEqual([])
  })

  it('keeps a size for a currency the filter never named', () => {
    const { content, dropped } = carryStackTiers(add(fixture(), 'Orb of Chance', 10), restyled)
    expect(dropped).toEqual([])
    expect(tierOf(content, 'Orb of Chance', 10)).toBe('currency->scalpelstacks->orb-of-chance/t1')
  })

  it('sits above a new upstream StackSize >= 3 block for the same base at 10', () => {
    const upstream = block(
      'Show # $type->currency->stacked $tier->t1',
      'StackSize >= 3',
      CC,
      `BaseType == "${EXALT}"`,
      'SetFontSize 45',
    )
    const { content } = carryStackTiers(local, fixture([upstream, S, A, B, C, REST]))
    expect(tierOf(content, EXALT, 10)).toBe('currency->scalpelstacks->exalted-orb/t1')
    expect(tierOf(content, EXALT, 9)).toBe('currency->stacked/t1')
  })

  it('drops sizes the online version brings along, unless there is no local copy yet', () => {
    expect(carryStackTiers(fixture(), local)).toEqual({ content: fixture(), dropped: [] })
    expect(carryStackTiers('', local)).toEqual({ content: local, dropped: [] })
  })

  it('does not copy a comment that sits above a block', () => {
    const noted = local.replace(/^(Show # .*scalpelstacks)/m, '# my note\n$1')
    expect(noted).toContain('# my note')
    expect(carryStackTiers(noted, fixture()).content).toBe(local)
  })

  it('carrying twice gives the same text', () => {
    const three = add(add(local, EXALT, 50), 'Regal Orb', 10)
    const once = carryStackTiers(three, restyled).content
    expect(carryStackTiers(once, restyled).content).toBe(once)
    expect(carryStackTiers(three, once).content).toBe(once)
    expect(stacks(once)).toHaveLength(3)
  })

  it('CRLF stays CRLF', () => {
    const next = fixture(undefined, '\r\n')
    const { content } = carryStackTiers(add(next, EXALT, 10), next)
    expect(content).toBe(add(next, EXALT, 10))
    expect(content.replace(/\r\n/g, '')).not.toContain('\n')
  })
})

describe('guards', () => {
  it('a FilterBlade size drag leaves ours alone', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'stack-drag-')), 'f.filter')
    writeFileSync(path, add(fixture(), EXALT, 20))
    updateStackThresholds(parseFilterFile(path, readFileSync(path, 'utf-8')), 20, 30)
    const out = readFileSync(path, 'utf-8')
    expect(sizes(out)).toEqual(['20'])
    expect(tierOf(out, 'Breach Splinter', 30)).toBe('currency->splinter/t1')
    expect(tierOf(out, 'Breach Splinter', 20)).toBe('currency->splinter/t2')
  })

  it('record ignores a stack target', () => {
    resetIntents()
    const payload = { visibility: 'Hide' as const }
    record({
      type: 'set-visibility',
      target: { typePath: 'currency->scalpelstacks->exalted-orb', tier: 't1' },
      payload,
      timestamp: 1,
    })
    expect(getIntents().intents).toEqual([])
    record({ type: 'set-visibility', target: { typePath: 'currency', tier: 'c' }, payload, timestamp: 2 })
    expect(getIntents().intents).toHaveLength(1)
    resetIntents()
  })
})
