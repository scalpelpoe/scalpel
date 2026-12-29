import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MOCK_USER_DATA = vi.hoisted(() =>
  require('node:path').join(require('node:os').tmpdir(), `scalpel-move-${Date.now()}`),
)

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => MOCK_USER_DATA) },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}))
vi.mock('../evaluation', () => ({ evaluateAndSend: vi.fn(), applyZoneAreaLevel: (item: unknown) => item }))
vi.mock('../overlay', () => ({ reloadFilterInGame: vi.fn() }))

const emitTierChanged = vi.hoisted(() => vi.fn())
vi.mock('../plugins/app-events', async (original) => ({ ...(await original<object>()), emitTierChanged }))

import { ipcMain } from 'electron'
import { getIntents, loadIntents } from '../filter/intent-recorder'
import { replayIntents } from '../filter/intent-replay'
import { renderFilterSelective } from '../filter/writer'
import { loadFilter } from '../filter-state'
import { register } from './editing'

type Handler = (
  event: unknown,
  ...args: unknown[]
) => { ok: boolean; error?: string; moved?: number; stranded?: string[] }

function handlerFor(channel: string, filterPath: string): Handler {
  const store = {
    get: (key: string) => (key === 'filterPath' ? filterPath : key === 'reloadOnSave' ? false : undefined),
  } as unknown as Parameters<typeof register>[0]
  register(store)
  const call = (ipcMain.handle as ReturnType<typeof vi.fn>).mock.calls.find((c) => c[0] === channel)
  if (!call) throw new Error(`handler ${channel} not registered`)
  return call[1] as Handler
}

/** The Trial Coin from the report: PoE2 tiers these by ItemLevel band. */
function itemJson(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    itemClass: 'Trial Coins',
    rarity: 'Currency',
    name: '',
    baseType: 'Djinn Barya',
    mapTier: 0,
    itemLevel: 83,
    areaLevel: 80,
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
    influence: [],
    explicits: [],
    implicits: [],
    enchants: [],
    ...over,
  })
}

function writeFilter(lines: string[]): string {
  const path = join(mkdtempSync(join(tmpdir(), 'scalpel-move-')), 'test.filter')
  writeFileSync(path, lines.join('\n'), 'utf-8')
  return path
}

/** The real ns-us layout: one base, four ItemLevel bands, hidden lower tiers. */
const TRIAL_COINS = [
  'Show # %HS4 $type->miscmapitemsextra $tier->trialkeysanctumtop !fragments_c',
  '\tItemLevel >= 80',
  '\tBaseType == "Djinn Barya"',
  '\tSetFontSize 42',
  '',
  'Hide # %H4 $type->miscmapitemsextra $tier->trialkeysanctum3 !fragments_c',
  '\tItemLevel >= 60',
  '\tItemLevel <= 79',
  '\tBaseType == "Djinn Barya"',
  '\tSetFontSize 42',
  '',
  'Show # $type->miscmapitemsextra $tier->relickeyssafe !apex_stier',
  '\tClass == "Vault Keys"',
  '\tSetFontSize 45',
  '',
]

beforeEach(() => (ipcMain.handle as ReturnType<typeof vi.fn>).mockClear())

describe('move-item-tier', () => {
  it('refuses a destination whose other conditions rule the item out', () => {
    // The reported bug: an ilvl 83 Djinn Barya cannot be caught by the 60-79
    // tier however it is named there, so the move wrote a change that did
    // nothing and the panel snapped back to trialkeysanctumtop.
    const path = writeFilter(TRIAL_COINS)
    loadFilter(path)
    loadIntents(path, 'test')
    const before = readFileSync(path, 'utf-8')

    const result = handlerFor('move-item-tier', path)(null, 'Djinn Barya', 0, 1, itemJson())

    expect(result.ok).toBe(false)
    expect(result.error).toContain('trialkeysanctum3')
    expect(readFileSync(path, 'utf-8')).toBe(before)
    expect(getIntents().intents).toHaveLength(0)
  })

  it('never strips the source down to a bare condition list', () => {
    // Even when the guard above is bypassed, the write itself must not delete the
    // BaseType line: `ItemLevel >= 80` alone shows every high-level drop in the
    // game with the trial-coin styling.
    const path = writeFilter(TRIAL_COINS)
    loadFilter(path)
    loadIntents(path, 'test')

    // Destination that the item *can* reach, so only the source guard is in play.
    handlerFor('move-item-tier', path)(null, 'Djinn Barya', 0, 1, '')

    const out = readFileSync(path, 'utf-8')
    const top = out.slice(0, out.indexOf('Hide #'))
    expect(top).toContain('BaseType == "Djinn Barya"')
  })

  it('refuses a class-rules destination that lists no bases', () => {
    const path = writeFilter(TRIAL_COINS)
    loadFilter(path)
    loadIntents(path, 'test')
    const before = readFileSync(path, 'utf-8')

    const result = handlerFor('move-item-tier', path)(null, 'Djinn Barya', 0, 2, itemJson())

    expect(result.ok).toBe(false)
    expect(result.error).toContain('no base types')
    expect(readFileSync(path, 'utf-8')).toBe(before)
  })

  it('still moves a base its tier can spare', () => {
    const path = writeFilter([
      'Show # $type->currency $tier->t1',
      '\tBaseType == "Divine Orb" "Chaos Orb"',
      '\tSetFontSize 45',
      '',
      'Show # $type->currency $tier->t2',
      '\tBaseType == "Orb of Alchemy"',
      '\tSetFontSize 40',
      '',
    ])
    loadFilter(path)
    loadIntents(path, 'test')

    const result = handlerFor('move-item-tier', path)(
      null,
      'Chaos Orb',
      0,
      1,
      itemJson({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' }),
    )

    expect(result.ok).toBe(true)
    const out = readFileSync(path, 'utf-8')
    expect(out).toContain('BaseType == "Divine Orb"')
    expect(out).toContain('BaseType == "Orb of Alchemy" "Chaos Orb"')
    expect(getIntents().intents.map((i) => i.type)).toEqual(['move-basetype'])
  })
})

/** An item two tiers name, moved through the second one and out again. */
const TWICE_NAMED = [
  'Show # $type->currency $tier->t1',
  '\tBaseType == "Divine Orb" "Chaos Orb"',
  '',
  'Show # $type->currency $tier->t2',
  '\tBaseType == "Orb of Alchemy" "Chaos Orb"',
  '',
  'Show # $type->currency $tier->t3',
  '\tBaseType == "Orb of Fusing"',
  '',
]

describe('plugins hear of a move', () => {
  beforeEach(() => emitTierChanged.mockClear())
  const chaos = itemJson({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' })

  it.each([
    ['move-item-tier', 'Chaos Orb'],
    ['batch-move-item-tier', ['Chaos Orb']],
  ])('from %s', (channel, base) => {
    const path = writeFilter(TWICE_NAMED)
    loadFilter(path)
    loadIntents(path, 'test')
    const move = handlerFor(channel, path)
    move(null, base, 0, 2, chaos)
    expect(emitTierChanged).toHaveBeenLastCalledWith(['Chaos Orb'], 'down')
    // These tests' store has no filter path, so the handler doesn't reload.
    loadFilter(path)
    expect(move(null, base, 2, 0, chaos).ok).toBe(true)
    expect(emitTierChanged).toHaveBeenLastCalledWith(['Chaos Orb'], 'up')
    expect(emitTierChanged).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['by name', ['Show # $type->currency $tier->t1', '\tBaseType == "Divine Orb" "Chaos Orb"'], undefined, 1],
    ['with its whole tier', ['Show # $type->currency $tier->t1', '\tBaseType == "Chaos Orb"'], undefined, 1],
    ['in all stacks', ['Show # $type->currency $tier->t1', '\tBaseType == "Divine Orb" "Chaos Orb"'], Infinity, 1],
    [
      'only in small stacks',
      [
        'Show # $type->currency $tier->big',
        '\tStackSize >= 5',
        '\tBaseType == "Chaos Orb"',
        '',
        'Show # $type->currency $tier->t1',
        '\tBaseType == "Divine Orb" "Chaos Orb"',
      ],
      4,
      0,
    ],
  ])('from hiding it %s', (_, tiers, maxStack, times) => {
    const path = writeFilter([...tiers, '', 'Hide # $type->currency $tier->t9', '\tBaseType == "Scroll of Wisdom"', ''])
    loadFilter(path)
    loadIntents(path, 'test')
    expect(handlerFor('hide-item', path)(null, 'Chaos Orb', chaos, maxStack)).toMatchObject({ ok: true })
    expect(emitTierChanged.mock.calls).toEqual(Array(times).fill([['Chaos Orb'], 'down']))
  })

  it('but not of a refused one', () => {
    const path = writeFilter(TRIAL_COINS)
    loadFilter(path)
    loadIntents(path, 'test')
    expect(handlerFor('move-item-tier', path)(null, 'Djinn Barya', 0, 1, itemJson()).ok).toBe(false)
    expect(emitTierChanged).not.toHaveBeenCalled()
  })
})

describe('moves through a tier that already named the base survive a sync', () => {
  const chaos = itemJson({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' })

  for (const channel of ['move-item-tier', 'batch-move-item-tier']) {
    it(channel, () => {
      const path = writeFilter(TWICE_NAMED)
      loadFilter(path)
      loadIntents(path, 'test')
      const move = handlerFor(channel, path)
      const base = channel === 'move-item-tier' ? 'Chaos Orb' : ['Chaos Orb']

      expect(move(null, base, 0, 1, chaos).ok).toBe(true)
      expect(move(null, base, 1, 2, chaos).ok).toBe(true)

      const replay = replayIntents(TWICE_NAMED.join('\n'), path, getIntents(), { forceApply: true })
      const { content } = renderFilterSelective(replay.filter, replay.modifiedBlocks, replay.removedBlocks)
      expect(replay.conflicts).toEqual([])
      expect(content).toBe(readFileSync(path, 'utf-8'))
      expect(content.match(/"Chaos Orb"/g)).toHaveLength(1)
    })
  }
})

describe('moving a base on from a Hide tier that already named it', () => {
  const lines = [
    'Show # $type->currency $tier->t1',
    '\tBaseType == "Divine Orb" "Chaos Orb"',
    '',
    'Hide # $type->currency $tier->hidden',
    '\tBaseType == "Scroll of Wisdom" "Chaos Orb"',
    '',
    'Show # $type->currency $tier->t3',
    '\tBaseType == "Orb of Fusing"',
    '',
    'Show # $type->currency $tier->restex',
    '\tClass "Stackable Currency"',
    '',
  ]
  const chaos = itemJson({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb', rarity: 'Normal', stackSize: 1 })

  // Both edits land in the same millisecond, so only the order they were recorded in tells them apart.
  beforeEach(() => void vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000))
  afterEach(() => void vi.mocked(Date.now).mockRestore())

  for (const [label, maxStack] of [
    ['hidden outright', undefined],
    ['hidden by stack size', Infinity],
  ] as const) {
    it(`survives a sync when it was ${label}`, () => {
      const path = writeFilter(lines)
      loadFilter(path)
      loadIntents(path, 'test')

      expect(handlerFor('hide-item', path)(null, 'Chaos Orb', chaos, maxStack)).toMatchObject({ ok: true })
      expect(handlerFor('move-item-tier', path)(null, 'Chaos Orb', 1, 2, chaos).ok).toBe(true)

      const replay = replayIntents(lines.join('\n'), path, getIntents(), { forceApply: true })
      const { content } = renderFilterSelective(replay.filter, replay.modifiedBlocks, replay.removedBlocks)
      expect(replay.conflicts).toEqual([])
      expect(content).toBe(readFileSync(path, 'utf-8'))
      expect(content.match(/"Chaos Orb"/g)).toHaveLength(1)
    })
  }
})

describe('moving the only base a tier names', () => {
  it('keeps that tier after a sync, as the live edit did', () => {
    const lines = [
      'Show # $type->currency $tier->t1',
      '\tBaseType == "Divine Orb"',
      '',
      'Show # $type->currency $tier->t2',
      '\tBaseType == "Chaos Orb"',
      '',
    ]
    const path = writeFilter(lines)
    loadFilter(path)
    loadIntents(path, 'test')
    const chaos = itemJson({ itemClass: 'Stackable Currency', baseType: 'Chaos Orb' })
    expect(handlerFor('move-item-tier', path)(null, 'Chaos Orb', 1, 0, chaos).ok).toBe(true)

    const replay = replayIntents(lines.join('\n'), path, getIntents(), { forceApply: true })
    const { content } = renderFilterSelective(replay.filter, replay.modifiedBlocks, replay.removedBlocks)
    expect(replay.conflicts).toEqual([])
    expect(content).toBe(readFileSync(path, 'utf-8'))
    expect(content).toContain('$tier->t2')
  })
})

describe('batch-move-item-tier', () => {
  it('leaves behind the base its source tier cannot give up, and says so', () => {
    const path = writeFilter([
      'Show # $type->currency $tier->t1',
      '\tBaseType == "Divine Orb" "Chaos Orb"',
      '\tSetFontSize 45',
      '',
      'Show # $type->currency $tier->t2',
      '\tBaseType == "Orb of Alchemy"',
      '\tSetFontSize 40',
      '',
    ])
    loadFilter(path)
    loadIntents(path, 'test')

    const result = handlerFor('batch-move-item-tier', path)(
      null,
      ['Divine Orb', 'Chaos Orb'],
      0,
      1,
      itemJson({ itemClass: 'Stackable Currency', baseType: 'Divine Orb' }),
    )

    expect(result.ok).toBe(true)
    expect(result.moved).toBe(1)
    expect(result.stranded).toEqual(['Chaos Orb'])
    // The source keeps a name, so it never widens to "every stackable currency".
    expect(readFileSync(path, 'utf-8')).toContain('BaseType == "Chaos Orb"')
  })
})

const CATCH_ALL = [
  'Show # $type->rares $tier->crafting',
  '\tRarity Rare',
  '\tBaseType == "Riveted Boots" "Steel Kite Shield"',
  '',
  'Show # $type->uniques $tier->t1',
  '\tRarity Unique',
  '\tBaseType == "Glorious Plate"',
  '',
  'Hide # $type->uniques $tier->hideable',
  '\tRarity Unique',
  '\tBaseType == "Coral Amulet"',
  '',
  'Hide # $type->hidelayer $tier->outdatedlevelflaska',
  '\tQuality 0',
  '\tClass == "Life Flasks" "Mana Flasks"',
  '\tBaseType "Large" "Medium" "Small"',
  '',
  'Hide # $type->hidelayer $tier->final',
  '\tClass "Life Flasks" "Mana Flasks" "Hybrid Flasks" "Shields"',
  '\tSetFontSize 18',
  '',
]

describe('move-item-tier off a catch-all (#595)', () => {
  it('adds the unique to the tier, leaves the catch-all alone, and survives a sync', () => {
    const path = writeFilter(CATCH_ALL)
    loadFilter(path)
    loadIntents(path, 'test')

    const result = handlerFor('move-item-tier', path)(
      null,
      'Steel Kite Shield',
      4,
      1,
      itemJson({ itemClass: 'Shields', baseType: 'Steel Kite Shield', rarity: 'Unique' }),
    )

    expect(result.ok).toBe(true)
    const upstream = CATCH_ALL.join('\n')
    expect(readFileSync(path, 'utf-8')).toBe(
      upstream.replace('BaseType == "Glorious Plate"', 'BaseType == "Glorious Plate" "Steel Kite Shield"'),
    )

    // The base is also named by an unrelated rares tier. Replayed as a move, it
    // would be mistaken for an upstream retier and reported as a conflict.
    const replay = replayIntents(upstream, path, getIntents())
    expect(replay.conflicts).toEqual([])
    const bases = (i: number): string[] | undefined =>
      replay.filter.blocks[i].conditions.find((c) => c.type === 'BaseType')?.values
    expect(bases(1)).toEqual(['Glorious Plate', 'Steel Kite Shield'])
    expect(bases(0)).toEqual(['Riveted Boots', 'Steel Kite Shield'])
  })
})
