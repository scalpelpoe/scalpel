import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sample from '@scalpel/stream-contract/fixtures/sample-snapshot.json'
import { type SnapshotItem, type StreamSnapshot, validateSnapshot } from '@scalpel/stream-contract'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  applyCapture,
  buildLocalSnapshot,
  type CapturedItem,
  CHARM_SLOT_TOLERANCE,
  createLocalGearStore,
  EMPTY_GEAR,
  gearCount,
  type LocalGear,
} from './local-gear'
import type { ProfileCharacter } from './sources/poe-ninja'

const ring = (sample as StreamSnapshot).equipment.Ring2 as SnapshotItem

function captured(name: string, itemClass: string, atUtc = '2026-12-07T12:00:00.000Z'): CapturedItem {
  return { item: { ...structuredClone(ring), name }, itemClass, atUtc }
}

const who: ProfileCharacter = {
  account: 'aer0_#2690',
  name: 'GassiusClay',
  league: 'Forbidden Rites',
  leagueUrl: 'forbiddenrites',
  level: 96,
  className: 'Gemling Legionnaire',
  updatedUtc: '2026-11-30T17:53:24Z',
  isCurrent: true,
  skills: [
    { name: 'Gas Arrow', icon: 'https://web.poecdn.com/gen/image/gas.png' },
    { name: 'Odd Art', icon: 'https://example.com/odd.png' },
  ],
}

describe('applyCapture', () => {
  it('replaces the item in a slot and keeps the rest', () => {
    let gear = applyCapture(EMPTY_GEAR, { kind: 'slot', slot: 'Helm' }, captured('Old Helm', 'Helmets'))
    gear = applyCapture(gear, { kind: 'slot', slot: 'Ring' }, captured('Band', 'Rings'))
    gear = applyCapture(gear, { kind: 'slot', slot: 'Helm' }, captured('New Helm', 'Helmets'))
    expect(gear.equipment.Helm?.item.name).toBe('New Helm')
    expect(gear.equipment.Ring?.item.name).toBe('Band')
    expect(EMPTY_GEAR).toEqual({ equipment: {}, flasks: {}, charms: [] })
  })

  it('clears the off hand under a two-handed weapon, but keeps a quiver under a bow', () => {
    let gear = applyCapture(EMPTY_GEAR, { kind: 'slot', slot: 'Offhand' }, captured('Tower', 'Shields'))
    gear = applyCapture(gear, { kind: 'slot', slot: 'Weapon' }, captured('Maul', 'Two Hand Maces'))
    expect(gear.equipment.Offhand).toBeUndefined()

    gear = applyCapture(gear, { kind: 'slot', slot: 'Offhand' }, captured('Arrows', 'Quivers'))
    gear = applyCapture(gear, { kind: 'slot', slot: 'Weapon' }, captured('Longbow', 'Bows'))
    expect(gear.equipment.Offhand?.item.name).toBe('Arrows')

    gear = applyCapture(gear, { kind: 'slot', slot: 'Weapon' }, captured('Sceptre', 'Sceptres'))
    expect(gear.equipment.Offhand?.item.name).toBe('Arrows')
  })

  it('keeps one flask of each kind', () => {
    let gear = applyCapture(EMPTY_GEAR, { kind: 'flask', flask: 'life' }, captured('Life A', 'Life Flasks'))
    gear = applyCapture(gear, { kind: 'flask', flask: 'mana' }, captured('Mana', 'Mana Flasks'))
    gear = applyCapture(gear, { kind: 'flask', flask: 'life' }, captured('Life B', 'Life Flasks'))
    expect(gear.flasks.life?.item.name).toBe('Life B')
    expect(gear.flasks.mana?.item.name).toBe('Mana')
    expect(gearCount(gear)).toBe(2)
  })

  it('places charms by where they were hovered', () => {
    const charm = (x: number | null) => ({ kind: 'charm', x }) as const
    let gear = applyCapture(EMPTY_GEAR, charm(1.5), captured('Middle', 'Charms'))
    gear = applyCapture(gear, charm(1.45), captured('Left', 'Charms'))
    // Hovering the same slot again replaces what was there.
    gear = applyCapture(gear, charm(1.5 + CHARM_SLOT_TOLERANCE / 2), captured('Middle 2', 'Charms'))
    expect(gear.charms.map((c) => c.item.name).sort()).toEqual(['Left', 'Middle 2'])
    // The same charm captured again never doubles up, wherever the cursor was.
    gear = applyCapture(gear, charm(null), captured('Left', 'Charms'))
    expect(gear.charms).toHaveLength(2)
  })

  it('never holds more charms than a belt can', () => {
    let gear: LocalGear = EMPTY_GEAR
    for (const [i, name] of ['A', 'B', 'C', 'D'].entries()) {
      gear = applyCapture(gear, { kind: 'charm', x: null }, captured(name, 'Charms', `2026-12-07T12:0${i}:00.000Z`))
    }
    expect(gear.charms.map((c) => c.item.name)).toEqual(['B', 'C', 'D'])
  })
})

describe('buildLocalSnapshot', () => {
  const now = new Date('2026-12-07T13:00:00.000Z')
  const opts = { now, hideCharacterName: false, recentMs: 3 * 3600_000 }

  it('builds a contract-valid snapshot from the profile character and the captures', () => {
    let gear = applyCapture(EMPTY_GEAR, { kind: 'slot', slot: 'Ring2' }, captured('Band', 'Rings'))
    gear = applyCapture(gear, { kind: 'slot', slot: 'Helm' }, captured('Crown', 'Helmets', '2026-12-01T00:00:00.000Z'))
    gear = applyCapture(gear, { kind: 'flask', flask: 'mana' }, captured('Mana', 'Mana Flasks'))
    gear = applyCapture(gear, { kind: 'flask', flask: 'life' }, captured('Life', 'Life Flasks'))
    gear = applyCapture(gear, { kind: 'charm', x: 1.6 }, captured('Right', 'Charms'))
    gear = applyCapture(gear, { kind: 'charm', x: 1.5 }, captured('Left', 'Charms'))

    const snapshot = buildLocalSnapshot(who, gear, opts)
    expect(validateSnapshot(snapshot).ok).toBe(true)
    expect(snapshot.character).toEqual({
      name: 'GassiusClay',
      class: 'Gemling Legionnaire',
      level: 96,
      league: 'Forbidden Rites',
      activeWeaponSet: 1,
    })
    expect(Object.keys(snapshot.equipment).sort()).toEqual(['Helm', 'Ring2'])
    expect(snapshot.flasks.map((f) => f.name)).toEqual(['Life', 'Mana'])
    expect(snapshot.charms.map((c) => c.name)).toEqual(['Left', 'Right'])
    // Only the recent capture is marked; art off GGG's CDN is dropped, the skill stays.
    expect(snapshot.patches).toEqual([{ slot: 'Ring2', atUtc: '2026-12-07T12:00:00.000Z' }])
    expect(snapshot.skills.map((s) => [s.gem.name, s.gem.icon])).toEqual([
      ['Gas Arrow', 'https://web.poecdn.com/gen/image/gas.png'],
      ['Odd Art', null],
    ])
    expect(snapshot.source).toEqual({ kind: 'scalpel', updatedUtc: now.toISOString() })
  })

  it('survives a sparse profile row and hides the name on request', () => {
    const snapshot = buildLocalSnapshot({ ...who, level: null, className: null, skills: [] }, EMPTY_GEAR, {
      ...opts,
      hideCharacterName: true,
    })
    expect(validateSnapshot(snapshot).ok).toBe(true)
    expect(snapshot.character).toMatchObject({ name: null, class: '', level: 1 })
  })
})

describe('createLocalGearStore', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'scalpel-gear-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('round-trips gear per character through the file', async () => {
    const file = join(dir, 'stream-gear.json')
    const gear = applyCapture(
      applyCapture(EMPTY_GEAR, { kind: 'slot', slot: 'Helm' }, captured('Crown', 'Helmets')),
      { kind: 'charm', x: 1.5 },
      captured('Charm', 'Charms'),
    )
    await createLocalGearStore(file).save('acct|One', gear)

    const reopened = createLocalGearStore(file)
    expect(await reopened.load('acct|One')).toEqual(gear)
    expect(await reopened.load('acct|Two')).toEqual(EMPTY_GEAR)
    await reopened.clear('acct|One')
    expect(await createLocalGearStore(file).load('acct|One')).toEqual(EMPTY_GEAR)
  })

  it('starts empty on a missing or corrupt file and drops items the contract rejects', async () => {
    const file = join(dir, 'stream-gear.json')
    expect(await createLocalGearStore(file).load('k')).toEqual(EMPTY_GEAR)

    writeFileSync(file, '{not json')
    expect(await createLocalGearStore(file).load('k')).toEqual(EMPTY_GEAR)

    const good = captured('Crown', 'Helmets')
    const bad = { ...captured('Broken', 'Rings'), item: { name: 'no base type' } }
    writeFileSync(
      file,
      JSON.stringify({ v: 1, characters: { k: { equipment: { Helm: good, Ring: bad }, charms: 'x' } } }),
    )
    expect(await createLocalGearStore(file).load('k')).toEqual({ equipment: { Helm: good }, flasks: {}, charms: [] })
  })

  it('keeps only the most recently captured characters', async () => {
    const file = join(dir, 'stream-gear.json')
    const store = createLocalGearStore(file)
    for (let i = 0; i < 14; i++) {
      const at = `2026-12-07T12:${String(i).padStart(2, '0')}:00.000Z`
      await store.save(`c${i}`, applyCapture(EMPTY_GEAR, { kind: 'slot', slot: 'Helm' }, captured('H', 'Helmets', at)))
    }
    const kept = Object.keys(JSON.parse(readFileSync(file, 'utf8')).characters)
    expect(kept).toHaveLength(12)
    expect(kept).not.toContain('c0')
    expect(kept).toContain('c13')
  })
})
