import { readFileSync, writeFileSync } from 'node:fs'
import { namesBase } from '@shared/filter-removal'
import { isSmallStackTier, isStackTier, STACK_FAMILY, STACK_LOOK_TIERS } from '@shared/stack-tiers'
import type { FilterBlock, FilterFile, PoeItem } from '@shared/types'
import { evaluateBlock } from './matcher'
import { parseFilterFile } from './parser'
import { detectIndent, serializeBlock } from './writer'

export interface StackLook {
  tier: string
  styleTag: string
  block: FilterBlock
  blockIndex: number
}

export type StackEdit = { ok: true; content: string } | { ok: false; error: string }

/** Far above any real stack, and small enough to never print as 1e+21. */
const MAX_SIZE = 100_000

const GONE: StackEdit = { ok: false, error: 'That stack size no longer exists.' }
const NO_LOOK: StackEdit = { ok: false, error: "That look isn't in this filter." }

const styleTagOf = (block: FilterBlock): string | undefined => block.inlineComment?.match(/(?:^|\s)!(\S+)/)?.[1]

export function listStackLooks(filter: FilterFile): StackLook[] {
  return STACK_LOOK_TIERS.flatMap((tier) => {
    const blockIndex = filter.blocks.findIndex(
      (b) => b.tierTag?.typePath === 'currency' && b.tierTag.tier === tier && styleTagOf(b) !== undefined,
    )
    const block = filter.blocks[blockIndex]
    return block ? [{ tier, styleTag: styleTagOf(block) as string, block, blockIndex }] : []
  })
}

export function stackLookOf(block: FilterBlock, looks: StackLook[]): StackLook | undefined {
  const tag = styleTagOf(block)
  return looks.find((l) => l.styleTag === tag)
}

export function withoutStyleTag(block: FilterBlock): FilterBlock {
  return { ...block, inlineComment: block.inlineComment?.replace(/\s*(?<!\S)!\S+/g, '') }
}

const valuesOf = (block: FilterBlock, type: string): string[] =>
  block.conditions.find((c) => c.type === type)?.values ?? []

const stackSizeOf = (block: FilterBlock): number => Number(valuesOf(block, 'StackSize')[0])

function bareItem(baseType: string, itemClass: string, stackSize: number): PoeItem {
  return {
    itemClass,
    rarity: 'Currency',
    name: '',
    baseType,
    mapTier: 0,
    itemLevel: 0,
    quality: 0,
    sockets: '',
    linkedSockets: 0,
    armour: 0,
    evasion: 0,
    energyShield: 0,
    ward: 0,
    block: 0,
    reqStr: 0,
    reqDex: 0,
    reqInt: 0,
    corrupted: false,
    identified: true,
    mirrored: false,
    synthesised: false,
    fractured: false,
    transfigured: false,
    blighted: false,
    scourged: false,
    zanaMemory: false,
    implicitCount: 0,
    gemLevel: 0,
    stackSize,
    influence: [],
    explicits: [],
    implicits: [],
    enchants: [],
    imbues: [],
  }
}

const itemOf = (block: FilterBlock, size: number): PoeItem =>
  bareItem(valuesOf(block, 'BaseType')[0] ?? '', valuesOf(block, 'Class')[0] ?? 'Stackable Currency', size)

function sizeError(filter: FilterFile, item: PoeItem): string | null {
  const size = item.stackSize
  if (!Number.isInteger(size) || size < 2) return 'Enter a whole number of 2 or more.'
  if (size > MAX_SIZE) return `Enter a number up to ${MAX_SIZE}.`
  const small = filter.blocks.find((b) => isSmallStackTier(b) && namesBase(b, item.baseType))
  if (small && size < stackSizeOf(small)) return 'This size is in the range of hidden small stacks.'
  const used = filter.blocks.some((block) => {
    if (isSmallStackTier(block)) return false
    if (!block.conditions.some((c) => c.type === 'StackSize' && Number(c.values[0]) === size)) return false
    const rest = block.conditions.filter((c) => c.type !== 'StackSize')
    return rest.length === 0 || evaluateBlock({ conditions: rest }, item).matches
  })
  return used ? `There's already a rule for stacks of ${size}.` : null
}

/** A block's header and body. A comment above the header is not part of it. */
function rangeOf(block: FilterBlock): [number, number] {
  return [block.lineStart - 1, block.bodyEndLine ?? block.lineEnd]
}

function splice(filter: FilterFile, start: number, count: number, lines: string[]): string {
  const out = [...filter.rawLines]
  out.splice(start, count, ...lines)
  return out.join(filter.eol ?? '\n')
}

/** The file without a block and the blank line that follows it. */
function cut(filter: FilterFile, block: FilterBlock): string {
  const [start, end] = rangeOf(block)
  return splice(filter, start, end - start + (filter.rawLines[end]?.trim() === '' ? 1 : 0), [])
}

// A lower range must win for every covered size. An earlier shared tier may
// catch some of them even when it doesn't catch a single.
function anchorFor(filter: FilterFile, item: PoeItem, small: boolean): FilterBlock | undefined {
  return filter.blocks.find((block) => {
    if (block.continue) return false
    const conditions = small ? block.conditions.filter((c) => c.type !== 'StackSize') : block.conditions
    return evaluateBlock({ conditions }, item).matches
  })
}

function place(filter: FilterFile, lines: string[], item: PoeItem, small = false): string | null {
  const anchor = anchorFor(filter, item, small)
  if (!anchor) return null
  let start = anchor.lineStart - 1
  // Checked line by line: the parser can count a comment from inside the block above.
  for (let n = anchor.leadingComment?.split('\n').length ?? 0; n > 0; n--) {
    if (!filter.rawLines[start - 1]?.trim().startsWith('#')) break
    start--
  }
  return splice(filter, start, 0, [...lines, ''])
}

const noAnchor = (baseType: string): StackEdit => ({
  ok: false,
  error: `This filter has no rule that catches ${baseType}.`,
})

/** Block text with a look's actions, marker and style tag. */
function styledLines(
  filter: FilterFile,
  block: Pick<FilterBlock, 'visibility' | 'conditions'>,
  tier: { typePath: string; tier: string },
  look: StackLook,
): string[] {
  const indent = detectIndent(filter.rawLines)
  // FilterBlade marks its own stack rules %D7 where the plain tier has %H7 or %HS7.
  const marker = look.block.inlineComment?.match(/%(?:HS|H|D)(\d+)/)?.[1]
  const inlineComment = [marker && `%D${marker}`, `$type->${tier.typePath}`, `$tier->${tier.tier}`, `!${look.styleTag}`]
    .filter(Boolean)
    .join(' ')
  const lines = serializeBlock(
    {
      id: '',
      visibility: block.visibility,
      conditions: block.conditions,
      actions: look.block.actions,
      continue: false,
      lineStart: 0,
      lineEnd: 0,
      inlineComment,
    },
    indent,
  )
  // FilterBlade always quotes names. serializeBlock only quotes those with spaces.
  const bases = block.conditions.find((c) => c.type === 'BaseType')?.values ?? []
  return lines.map((line) =>
    line.startsWith(`${indent}BaseType `) ? `${indent}BaseType == ${bases.map((b) => `"${b}"`).join(' ')}` : line,
  )
}

function stackTypePath(baseType: string): string {
  const slug = baseType
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `${STACK_FAMILY}->${slug}`
}

function resizedLines(filter: FilterFile, block: FilterBlock, size: number): string[] {
  return filter.rawLines
    .slice(...rangeOf(block))
    .map((line) => line.replace(/^(\s*StackSize\s*(?:>=|<=|==|>|<|=)?\s*)\d+/, (_, head) => `${head}${size}`))
}

/** Hide only this currency up to and including the chosen size. */
export function hideSmallStacks(filter: FilterFile, item: PoeItem, limit: number): StackEdit {
  if (!Number.isInteger(limit) || limit < 1 || limit >= MAX_SIZE) return { ok: false, error: 'Invalid stack limit.' }
  const base = item.baseType
  if (item.itemClass !== 'Stackable Currency' || !base.trim() || /["\r\n\0]/.test(base)) {
    return { ok: false, error: 'Choose a stackable currency.' }
  }
  const own = filter.blocks.filter((b) => isStackTier(b) && namesBase(b, base))
  if (own.some((b) => !isSmallStackTier(b) && stackSizeOf(b) <= limit)) {
    return { ok: false, error: 'Choose a limit below the first added stack size.' }
  }
  const previous = own.find(isSmallStackTier)
  const rest = previous ? parseFilterFile(filter.path, cut(filter, previous)) : filter
  const indent = detectIndent(rest.rawLines)
  const lines = previous
    ? resizedLines(filter, previous, limit + 1)
    : [
        `Hide # $type->${stackTypePath(base)} $tier->small`,
        `${indent}StackSize < ${limit + 1}`,
        `${indent}Class == "Stackable Currency"`,
        `${indent}BaseType == "${base}"`,
      ]
  const content = place(rest, lines, bareItem(base, item.itemClass, 1), true)
  return content === null ? noAnchor(base) : { ok: true, content }
}

export function addStackTier(
  filter: FilterFile,
  base: { baseType: string; itemClass: string },
  size: number,
  lookTier: string,
): StackEdit {
  const item = bareItem(base.baseType, base.itemClass, size)
  const error = sizeError(filter, item)
  if (error) return { ok: false, error }
  const look = listStackLooks(filter).find((l) => l.tier === lookTier)
  if (!look) return NO_LOOK

  const typePath = stackTypePath(base.baseType)
  const highest = Math.max(
    0,
    ...filter.blocks.filter((b) => b.tierTag?.typePath === typePath).map((b) => Number(b.tierTag?.tier.slice(1)) || 0),
  )
  const lines = styledLines(
    filter,
    {
      visibility: 'Show',
      conditions: [
        { type: 'StackSize', operator: '>=', values: [String(size)], explicitOperator: true },
        { type: 'Class', operator: '==', values: [base.itemClass], explicitOperator: true },
        { type: 'BaseType', operator: '==', values: [base.baseType], explicitOperator: true },
      ],
    },
    { typePath, tier: `t${highest + 1}` },
    look,
  )
  const content = place(filter, lines, item)
  return content === null ? noAnchor(base.baseType) : { ok: true, content }
}

export function resizeStackTier(filter: FilterFile, blockIndex: number, size: number): StackEdit {
  const block = filter.blocks[blockIndex]
  if (!block || !isStackTier(block) || isSmallStackTier(block)) return GONE
  const lines = resizedLines(filter, block, size)
  const rest = parseFilterFile(filter.path, cut(filter, block))
  const item = itemOf(block, size)
  const error = sizeError(rest, item)
  if (error) return { ok: false, error }
  const content = place(rest, lines, item)
  return content === null ? noAnchor(item.baseType) : { ok: true, content }
}

export function setStackLook(filter: FilterFile, blockIndex: number, lookTier: string): StackEdit {
  const block = filter.blocks[blockIndex]
  if (!block?.tierTag || !isStackTier(block) || isSmallStackTier(block)) return GONE
  const look = listStackLooks(filter).find((l) => l.tier === lookTier)
  if (!look) return NO_LOOK
  const [start, end] = rangeOf(block)
  const lines = styledLines(filter, { visibility: 'Show', conditions: block.conditions }, block.tierTag, look)
  return { ok: true, content: splice(filter, start, end - start, lines) }
}

export function removeStackTier(filter: FilterFile, blockIndex: number): StackEdit {
  const block = filter.blocks[blockIndex]
  if (!block || !isStackTier(block)) return GONE
  return { ok: true, content: cut(filter, block) }
}

const stackSizesIn = (block: FilterBlock): number[] =>
  block.conditions.filter((c) => c.type === 'StackSize').map((c) => Number(c.values[0]))

/** True when an earlier rule takes the block's stacks, or the block takes stacks
 *  that belong to a rule for a bigger size. */
function isMisplaced(filter: FilterFile, block: FilterBlock): boolean {
  if (isSmallStackTier(block)) return anchorFor(filter, itemOf(block, 1), true) !== block
  const size = stackSizeOf(block)
  const winner = (stackSize: number, blocks: FilterBlock[]): FilterBlock | undefined =>
    blocks.find((b) => !b.continue && evaluateBlock(b, itemOf(block, stackSize)).matches)
  if (winner(size, filter.blocks) !== block) return true

  const later = filter.blocks.slice(filter.blocks.indexOf(block) + 1)
  const bigger = new Set(later.flatMap(stackSizesIn).filter((n) => n > size))
  return [...bigger].some((n) => {
    if (winner(n, filter.blocks) !== block) return false
    const next = winner(n, later)
    return next !== undefined && stackSizesIn(next).some((s) => s > size)
  })
}

/** Move the stack sizes that an edit elsewhere in the filter left in the wrong
 *  place. Only their position changes, and blocks that still work stay put. */
export function settleStackTiers(content: string): string {
  let filter = parseFilterFile('settle', content)
  let settled = content
  for (const { tierTag } of filter.blocks.filter(isStackTier)) {
    const block = filter.blocks.find(
      (b) => b.tierTag?.typePath === tierTag?.typePath && b.tierTag?.tier === tierTag?.tier,
    )
    if (!block || !isMisplaced(filter, block)) continue
    const lines = filter.rawLines.slice(...rangeOf(block))
    const moved = place(
      parseFilterFile('settle', cut(filter, block)),
      lines,
      itemOf(block, stackSizeOf(block)),
      isSmallStackTier(block),
    )
    if (moved === null) continue
    settled = moved
    filter = parseFilterFile('settle', settled)
  }
  return settled
}

/** `settleStackTiers` on a file that was just written. */
export function settleStackFile(path: string): void {
  const written = readFileSync(path, 'utf-8')
  const settled = settleStackTiers(written)
  if (settled !== written) writeFileSync(path, settled, 'utf-8')
}

/**
 * Put the stack sizes of `previous` into `next`, a newer version of the filter.
 * The local file is the record of these blocks, not the edit log or the online
 * version, so any that `next` brings along are dropped. `dropped` names the
 * currencies left out because the new version no longer lists them: naming an
 * item the game has removed can stop the whole filter from loading.
 */
export function carryStackTiers(previous: string, next: string): { content: string; dropped: string[] } {
  const old = parseFilterFile('previous', previous)
  const ours = old.blocks.filter(isStackTier)
  const dropped = new Set<string>()
  let filter = parseFilterFile('next', next)
  // Without a local copy there is no record yet, so the online blocks stay.
  if (!previous || (ours.length === 0 && !filter.blocks.some(isStackTier))) return { content: next, dropped: [] }

  // Bottom up, so the line numbers of the blocks still to cut stay valid.
  for (const block of filter.blocks.filter(isStackTier).reverse()) {
    filter = { ...filter, rawLines: cut(filter, block).split(filter.eol ?? '\n') }
  }
  filter = parseFilterFile('next', filter.rawLines.join(filter.eol ?? '\n'))

  const listed = (file: FilterFile, base: string): boolean =>
    file.blocks.some((b) => !isStackTier(b) && namesBase(b, base))
  const looks = listStackLooks(filter)

  for (const block of ours) {
    const item = itemOf(block, stackSizeOf(block))
    if (listed(old, item.baseType) && !listed(filter, item.baseType)) {
      dropped.add(item.baseType)
      continue
    }
    const look = stackLookOf(block, looks)
    const lines =
      look && block.tierTag ? styledLines(filter, block, block.tierTag, look) : old.rawLines.slice(...rangeOf(block))
    const content = place(filter, lines, item, isSmallStackTier(block))
    if (content === null) dropped.add(item.baseType)
    else filter = parseFilterFile('next', content)
  }

  return { content: filter.rawLines.join(filter.eol ?? '\n'), dropped: [...dropped] }
}
