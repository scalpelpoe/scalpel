import type { Passives } from '@scalpel/stream-contract'
import { describe, expect, it } from 'vitest'
import { sampleSnapshot } from '../test-helpers'
import { allocatedBounds, buildModel, hubBounds, type RawTree } from './model'
import { allocationOf, lineState } from './scene'

const node = (skill: number, group: number, extra: object = {}) => ({
  skill,
  name: `Node ${skill}`,
  icon: 'a.dds',
  stats: [`stat ${skill}`],
  group,
  orbit: 0,
  orbitIndex: 0,
  ...extra,
}) // prettier-ignore

/** A Huntress hub at 0,0 with two ascendancies drawn far away, as Path of Building exports them. */
function rawTree(): RawTree {
  return {
    groups: [
      { x: 1000, y: 0, nodes: [1, 2, 3] },
      { x: 9000, y: 9100, nodes: [10, 11] },
      { x: -9000, y: 9000, nodes: [20] },
      null,
      { x: 5000, y: 0, nodes: [30, 31] },
    ],
    constants: { orbitRadii: [0], orbitAnglesByOrbit: [[0]] },
    nodeOverlay: {},
    jewelSlots: [3],
    classes: [
      {
        name: 'Huntress',
        background: { image: 'Huntress', x: 0, y: 0, width: 1500 },
        ascendancies: [
          {
            id: 'Ritualist',
            name: 'Ritualist',
            internalId: 'Huntress2',
            background: { image: 'Ritualist', x: 9000, y: 9000, width: 1500 },
          },
          {
            id: 'Amazon',
            name: 'Amazon',
            internalId: 'Huntress1',
            background: { image: 'Amazon', x: -9000, y: 9000, width: 1500 },
          },
        ],
      },
    ],
    nodes: {
      1: node(1, 1, { connections: [{ id: 2, orbit: 0 }] }),
      2: node(2, 1, { isKeystone: true, options: { Ritualist: { name: 'Switched', stats: ['new'] } } }),
      3: node(3, 1, { isJewelSocket: true }),
      10: node(10, 2, { ascendancyName: 'Ritualist', connections: [{ id: 11, orbit: 0 }] }),
      11: node(11, 2, { ascendancyName: 'Ritualist' }),
      20: node(20, 3, { ascendancyName: 'Amazon' }),
      30: node(30, 5, { unlockConstraint: { nodes: [10] } }),
      31: node(31, 5, { variantRequirement: { nodeId: 10 } }),
    },
  } as RawTree
}

describe('buildModel', () => {
  it("moves the character's ascendancy onto the hub and hides the others", () => {
    const m = buildModel(rawTree(), 'Huntress2', new Set())
    expect(m.ascendancy).toBe('Ritualist')
    expect(m.nodes.get(10)).toMatchObject({ x: 0, y: 100, hidden: false })
    expect(m.nodes.get(20)?.hidden).toBe(true)
    expect(m.hub?.bg).toBe('Ritualist')
    expect(hubBounds(m)).toEqual([-1500, -1500, 1500, 1500])
  })

  it('switches nodes the ascendancy changes', () => {
    expect(buildModel(rawTree(), 'Huntress2', new Set()).nodes.get(2)).toMatchObject({
      name: 'Switched',
      stats: ['new'],
    })
    expect(buildModel(rawTree(), 'Huntress1', new Set()).nodes.get(2)?.name).toBe('Node 2')
  })

  it('hides locked nodes until they are unlocked or allocated', () => {
    const hidden = (...ids: number[]) => {
      const m = buildModel(rawTree(), 'Huntress2', new Set(ids))
      return [30, 31].map((id) => m.nodes.get(id)?.hidden)
    }
    expect(hidden()).toEqual([true, true])
    expect(hidden(10)).toEqual([false, true])
    expect(hidden(31)).toEqual([true, false])
  })

  it('draws the plain tree for a class the files do not know', () => {
    const m = buildModel(rawTree(), 'Templar9', new Set([1]))
    expect(m.ascendancy).toBeNull()
    expect(m.hub).toBeNull()
    expect(m.nodes.get(1)?.hidden).toBe(false)
    expect(m.nodes.get(10)?.hidden).toBe(true)
  })

  it('frames allocated nodes and ignores ids the tree no longer has', () => {
    const m = buildModel(rawTree(), 'Huntress2', new Set([30, 10, 777]))
    expect(allocatedBounds(m, [30, 10, 777])).toEqual([-1500, -1500, 5250, 1500])
  })
})

describe('allocationOf', () => {
  it('maps weapon sets, chosen attributes and socketed jewels to nodes', () => {
    const { jewels } = sampleSnapshot()
    const passives: Passives = {
      classId: 'Huntress2',
      nodes: [1, 3],
      sets: [[10], [11]],
      overrides: [{ name: 'Strength', icon: null, stats: ['+5 to Strength'], nodes: [1] }],
      sockets: [
        { slot: 0, jewel: 0, radius: 1200, radiusMin: null },
        { slot: 99, jewel: 0, radius: null, radiusMin: null },
      ],
    }
    const a = allocationOf(passives, jewels, rawTree().jewelSlots)
    expect([...a.all]).toEqual([1, 3, 10, 11])
    expect([a.sets.get(1), a.sets.get(10), a.sets.get(11)]).toEqual([undefined, 1, 2])
    expect(a.overrides.get(1)?.name).toBe('Strength')
    expect([...a.jewels]).toEqual([[3, { item: jewels[0], radius: 1200, radiusMin: null }]])
  })
})

describe('lineState', () => {
  const raw = rawTree()
  raw.nodes[9] = {
    ...node(9, 2, { ascendancyName: 'Ritualist', isAscendancyStart: true, connections: [{ id: 10, orbit: 0 }] }),
  }
  raw.groups[1]?.nodes.push(9)
  const state = (a: number, b: number, nodes: number[], sets: number[][] = []) => {
    const allocation = allocationOf({ classId: 'Huntress2', nodes, sets, overrides: [], sockets: [] }, [], [])
    return lineState({ a, b }, buildModel(raw, 'Huntress2', allocation.all), allocation)
  }

  it("lights the line from the ascendancy's start, which GGG never lists as allocated", () => {
    expect(state(9, 10, [10])).toBe('Active')
    expect(state(9, 10, [])).toBe('Normal')
  })

  it('colours lines by weapon set and leaves lines between two sets unlit', () => {
    expect(state(1, 2, [1], [[2]])).toBe('Set1')
    expect(state(1, 2, [], [[1, 2]])).toBe('Set1')
    expect(state(1, 2, [], [[1], [2]])).toBe('Normal')
    expect(state(1, 2, [1])).toBe('Normal')
  })
})
