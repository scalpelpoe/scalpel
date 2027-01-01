import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const MOCK_USER_DATA = vi.hoisted(() =>
  require('node:path').join(require('node:os').tmpdir(), `scalpel-stacks-${Date.now()}`),
)
const poeVersion = vi.hoisted(() => vi.fn(() => 2))

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => MOCK_USER_DATA) },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}))
vi.mock('../evaluation', () => ({ evaluateAndSend: vi.fn(), applyZoneAreaLevel: (item: unknown) => item }))
vi.mock('../overlay', () => ({ reloadFilterInGame: vi.fn() }))
vi.mock('../profiles/profile-settings', () => ({
  getProfileBackedSetting: (store: { get: (key: string) => unknown }, key: string) => store.get(key),
}))
vi.mock('../game-state', async (original) => ({ ...(await original<object>()), getPoeVersion: poeVersion }))

import { ipcMain } from 'electron'
import type { FilterBlock } from '@shared/types'
import { isStackTier } from '@shared/stack-tiers'
import { getIntents, loadIntents } from '../filter/intent-recorder'
import { getCurrentFilter, loadFilter } from '../filter-state'
import { clearHistory, getHistory, undoLast } from '../history'
import { register } from './editing'

const FILTER = [
  'Show # %H8 $type->verisium $tier->massive !xeno_b',
  '\tStackSize >= 10',
  '\tBaseType == "Verisium"',
  '\tSetFontSize 42',
  '',
  'Show # %H7 $type->currency $tier->b !currency_b',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Chaos Orb"',
  '\tSetFontSize 42',
  '\tSetTextColor 0 0 0 255',
  '',
  'Show # %H6 $type->currency $tier->c !currency_c',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Exalted Orb" "Vaal Orb"',
  '\tSetFontSize 40',
  '\tSetTextColor 1 1 1 255',
  '',
  'Hide # %H1 $type->currency $tier->supplieslow !currency_supply4',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Transmutation Shard"',
  '\tSetFontSize 35',
  '',
  'Show # $type->currency $tier->restex !utility_unknownitem',
  '\tClass == "Stackable Currency"',
  '\tSetFontSize 45',
  '',
].join('\n')

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

let path: string
const item = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    itemClass: 'Stackable Currency',
    rarity: 'Currency',
    name: 'Exalted Orb',
    baseType: 'Exalted Orb',
    stackSize: 1,
    mapTier: 0,
    itemLevel: 0,
    quality: 0,
    sockets: '',
    influence: [],
    explicits: [],
    implicits: [],
    enchants: [],
    ...over,
  })
const call = (channel: string, ...args: unknown[]): { ok: boolean; error?: string } => {
  const found = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === channel)
  if (!found) throw new Error(`handler ${channel} not registered`)
  return (found[1] as (...a: unknown[]) => { ok: boolean; error?: string })(null, ...args)
}
const read = (): string => readFileSync(path, 'utf-8')
const blocks = (): FilterBlock[] => getCurrentFilter()?.blocks ?? []
const ours = (): FilterBlock[] => blocks().filter(isStackTier)
const ourIndex = (): number => blocks().findIndex(isStackTier)
const sizeOf = (b: FilterBlock): string | undefined => b.conditions.find((c) => c.type === 'StackSize')?.values[0]

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear()
  poeVersion.mockReturnValue(2)
  const dir = mkdtempSync(join(tmpdir(), 'scalpel-stacks-'))
  dirs.push(dir)
  path = join(dir, 'test.filter')
  writeFileSync(path, FILTER, 'utf-8')
  loadFilter(path)
  loadIntents(path, 'test')
  clearHistory()
  register({
    get: (key: string) => (key === 'filterPath' ? path : key === 'reloadOnSave' ? false : undefined),
  } as unknown as Parameters<typeof register>[0])
})

describe('adding a stack size', () => {
  it('writes one block, with an undo step and nothing in the sync log', () => {
    expect(call('add-stack-size', 10, 'b', item())).toEqual({ ok: true })
    expect(ours()).toHaveLength(1)
    expect(sizeOf(ours()[0])).toBe('10')
    expect(getHistory()).toHaveLength(1)
    expect(getIntents().intents).toHaveLength(0)
  })

  it('leaves the file and history alone when refused', () => {
    expect(call('add-stack-size', 1, 'b', item()).ok).toBe(false)
    expect(call('add-stack-size', 1e21, 'b', item()).ok).toBe(false)
    poeVersion.mockReturnValue(1)
    expect(call('add-stack-size', 10, 'b', item()).ok).toBe(false)
    expect(read()).toBe(FILTER)
    expect(getHistory()).toHaveLength(0)
  })
})

describe('the small stack limit', () => {
  it('keeps a shared boundary unchanged and restores the file on undo', () => {
    expect(call('hide-small-stacks', 9, item()).ok).toBe(true)
    const before = read()
    expect(call('update-stack-thresholds', 10, 12, item()).ok).toBe(false)
    expect(read()).toBe(before)
    expect(undoLast(path).ok).toBe(true)
    expect(read()).toBe(FILTER)
  })

  it('only writes valid limits for PoE2 currency and respects external edits', () => {
    for (const limit of [0, -1, 1.5, 20, NaN, Infinity]) expect(call('hide-small-stacks', limit, item()).ok).toBe(false)
    expect(call('hide-small-stacks', 1, item({ itemClass: 'Boots' })).ok).toBe(false)
    poeVersion.mockReturnValue(1)
    expect(call('hide-small-stacks', 1, item()).ok).toBe(false)
    expect(getHistory()).toHaveLength(0)
    expect(read()).toBe(FILTER)
    poeVersion.mockReturnValue(2)
    writeFileSync(path, FILTER + '# changed')
    expect(call('hide-small-stacks', 1, item()).ok).toBe(false)
    expect(read()).toBe(FILTER + '# changed')
  })

  it('resizes the upper tier when both ranges meet and removes the lower range independently', () => {
    expect(call('hide-small-stacks', 1, item()).ok).toBe(true)
    expect(call('add-stack-size', 2, 'b', item()).ok).toBe(true)
    expect(call('update-stack-thresholds', 2, 10, item()).ok).toBe(true)
    expect(read()).toContain('StackSize < 2')
    expect(read()).toContain('StackSize >= 10')
    expect(getHistory()).toHaveLength(3)
    expect(getIntents().intents).toHaveLength(0)
    const small = blocks().findIndex((b) => b.tierTag?.tier === 'small')
    expect(call('set-stack-look', small, 'c', item()).ok).toBe(false)
    expect(call('remove-stack-size', small, item()).ok).toBe(true)
    expect(ours().map(sizeOf)).toEqual(['10'])
    expect(call('remove-stack-size', ourIndex(), item()).ok).toBe(true)
    expect(read()).toBe(FILTER)
  })
})

describe('the largest stack', () => {
  it('limits new and dragged sizes', () => {
    const orb = item({ baseType: 'Exalted Orb', maxStackSize: 20 })
    expect(call('add-stack-size', 21, 'b', orb)).toEqual({ ok: false, error: 'Exalted Orb only stacks up to 20.' })
    expect(call('add-stack-size', 20, 'b', orb).ok).toBe(true)
    expect(call('update-stack-thresholds', 20, 21, orb).ok).toBe(false)
    expect(ours().map(sizeOf)).toEqual(['20'])
  })
})

describe('editing an added stack size', () => {
  beforeEach(() => {
    call('add-stack-size', 10, 'b', item())
  })

  it('removes it without a trace', () => {
    expect(call('remove-stack-size', ourIndex(), item())).toEqual({ ok: true })
    expect(read()).toBe(FILTER)
  })

  it('refuses a block that is not a stack size, or belongs to another currency', () => {
    const before = read()
    const other = item({ baseType: 'Chaos Orb' })
    expect(call('remove-stack-size', 0, item()).ok).toBe(false)
    expect(call('set-stack-look', 0, 'c', item()).ok).toBe(false)
    expect(call('remove-stack-size', ourIndex(), other).ok).toBe(false)
    expect(read()).toBe(before)
  })

  it('moves only its own boundary, though another item uses the same number', () => {
    expect(call('update-stack-thresholds', 10, 15, item())).toEqual({ ok: true })
    expect(sizeOf(ours()[0])).toBe('15')
    expect(sizeOf(blocks()[0])).toBe('10')
  })

  it("stays put when FilterBlade's boundary with the same number moves", () => {
    call('update-stack-thresholds', 10, 15, item({ baseType: 'Verisium', itemClass: 'Augment' }))
    expect(sizeOf(ours()[0])).toBe('10')
    expect(sizeOf(blocks()[0])).toBe('15')
  })

  it("keeps its place when another currency's drag passes its size", () => {
    const splinters = [
      ['t1', '20'],
      ['t2', '8'],
    ].flatMap(([tier, size]) => [
      `Show # %H6 $type->currency->splinter $tier->${tier} !fragments_splinter`,
      `\tStackSize >= ${size}`,
      '\tClass == "Stackable Currency"',
      '\tBaseType == "Breach Splinter" "Simulacrum Splinter"',
      '\tSetFontSize 45',
      '',
    ])
    writeFileSync(path, [...splinters, FILTER].join('\n'), 'utf-8')
    loadFilter(path)
    call('add-stack-size', 10, 'b', item({ baseType: 'Breach Splinter' }))
    expect(
      blocks()
        .map((b) => b.tierTag?.tier)
        .slice(0, 3),
    ).toEqual(['t1', 't1', 't2'])
    call('update-stack-thresholds', 8, 15, item({ baseType: 'Simulacrum Splinter' }))
    expect(blocks().slice(0, 2).map(sizeOf)).toEqual(['20', '15'])
    expect(ours().map(sizeOf)).toEqual(['10'])
    expect(ourIndex()).toBeGreaterThan(1)
  })

  it('stops following its look once restyled, but not when hidden', () => {
    const block = ours()[0]
    call('save-block-edit', ourIndex(), { ...block, visibility: 'Hide' }, item())
    expect(ours()[0].inlineComment).toContain('!currency_b')
    const actions = block.actions.map((a) => (a.type === 'SetFontSize' ? { ...a, values: ['30'] } : a))
    call('save-block-edit', ourIndex(), { ...block, actions }, item())
    expect(ours()[0].inlineComment).not.toContain('!')
    expect(ours()[0].tierTag).toEqual(block.tierTag)
    expect(getIntents().intents).toHaveLength(0)
  })

  it('never takes another currency', () => {
    const from = blocks().findIndex((b) => b.tierTag?.tier === 'c')
    const before = read()
    const vaal = item({ baseType: 'Vaal Orb', stackSize: 20 })
    expect(call('move-item-tier', 'Vaal Orb', from, ourIndex(), vaal).ok).toBe(false)
    expect(call('move-item-tier', 'Vaal Orb', from, ourIndex(), '').ok).toBe(false)
    expect(call('batch-move-item-tier', ['Vaal Orb'], from, ourIndex(), vaal).ok).toBe(false)
    expect(read()).toBe(before)
  })

  it.each([
    ['one at a time', 'move-item-tier', 'Exalted Orb'],
    ['in a batch', 'batch-move-item-tier', ['Exalted Orb']],
  ])('keeps working when its currency moves to a tier higher in the file, %s', (_how, channel, what) => {
    const at = (tier: string): number => blocks().findIndex((b) => b.tierTag?.tier === tier)
    expect(ourIndex()).toBeGreaterThan(at('b'))
    expect(call(channel, what, at('c'), at('b'), item()).ok).toBe(true)
    expect(ourIndex()).toBeLessThan(at('b'))
    expect(ours().map(sizeOf)).toEqual(['10'])
    expect(getHistory()).toHaveLength(2)
  })

  it("does not restyle when FilterBlade's boundary moves", () => {
    writeFileSync(path, read().replace('SetTextColor 0 0 0 255\n\nShow # %D7', 'SetTextColor 9 9 9 255\n\nShow # %D7'))
    loadFilter(path)
    const before = ours()[0].actions
    call('update-stack-thresholds', 10, 15, item({ baseType: 'Verisium', itemClass: 'Augment' }))
    expect(blocks()[1].actions).not.toEqual(before)
    expect(ours()[0].actions).toEqual(before)
  })

  it('does not write over a change made outside Scalpel', () => {
    const outside = `${read()}# mine\n`
    writeFileSync(path, outside, 'utf-8')
    expect(call('add-stack-size', 20, 'b', item()).ok).toBe(false)
    expect(read()).toBe(outside)
    expect(call('add-stack-size', 20, 'b', item()).ok).toBe(true)
    expect(read()).toContain('# mine')
  })

  it('hides small stacks and keeps the added size', () => {
    expect(call('hide-item', 'Exalted Orb', item(), 9)).toEqual({ ok: true })
    expect(ours()[0].visibility).toBe('Show')
    expect(blocks().find((b) => b.tierTag?.tier === 'supplieslow')?.conditions[1].values).toContain('Exalted Orb')
  })

  it('hides every stack, the added size included', () => {
    expect(call('hide-item', 'Exalted Orb', item(), Number.POSITIVE_INFINITY)).toEqual({ ok: true })
    expect(ours()[0].visibility).toBe('Hide')
    expect(getIntents().intents.every((i) => !i.target.typePath.includes('scalpelstacks'))).toBe(true)
  })
})
