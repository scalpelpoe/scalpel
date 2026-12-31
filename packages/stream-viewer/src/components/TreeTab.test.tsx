// @vitest-environment jsdom
import type { StreamSnapshot } from '@scalpel/stream-contract'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TREE_BASE } from '../config'
import { jsonResponse, sampleHead, sampleSnapshot } from '../test-helpers'
import { loadIndex } from '../tree/load'
import { buildModel, type RawTree } from '../tree/model'
import { GearPanel } from './GearPanel'
import { keystonesIn } from './TreeTab'

const withPassives = (): StreamSnapshot => ({
  ...sampleSnapshot(),
  keystones: [{ name: 'Resonance', icon: null, stats: ['Gain Power Charges'] }],
  passives: { classId: 'Shadow1', nodes: [1], sets: [], overrides: [], sockets: [] },
})

const show = (snapshot: StreamSnapshot) =>
  render(<GearPanel snapshot={snapshot} head={sampleHead()} now={Date.now()} placement="below" />)

beforeEach(() =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse({}, 503)),
  ),
)
afterEach(() => vi.unstubAllGlobals())

describe('Tree tab', () => {
  it('replaces Keystones only when the snapshot has passives', () => {
    const view = show(sampleSnapshot())
    expect(screen.getByRole('tab', { name: 'Keystones' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Keystones' }))
    view.rerender(<GearPanel snapshot={withPassives()} head={sampleHead()} now={Date.now()} placement="below" />)
    expect(screen.queryByRole('tab', { name: 'Keystones' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Tree' })).toHaveAttribute('aria-selected', 'true')
  })

  it('still lists keystones when the tree files are out of reach', async () => {
    show(withPassives())
    fireEvent.click(screen.getByRole('tab', { name: 'Tree' }))
    expect(await screen.findByText("Couldn't load the passive tree right now.")).toBeInTheDocument()
    expect(screen.getByText('Resonance')).toBeInTheDocument()
  })

  // The index stays loaded for the tests after this one.
  it("takes names and art from the hosted index, whatever the streamer's Scalpel sent", async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('index.json')
        ? jsonResponse({
            schema: 1,
            version: '1_0',
            data: 'd',
            art: 'a',
            classes: { Shadow1: 'Assassin' },
            images: {
              classes: { Assassin: 'art/assassin.webp' },
              keystones: { resonancekeystone: 'art/resonance.webp' },
            },
          })
        : jsonResponse({}, 503),
    )
    await loadIndex()
    const snapshot = withPassives()
    snapshot.keystones[0].icon = 'https://assets.poe.ninja/poe2/tree/passives/resonancekeystone.webp'
    const { container } = show(snapshot)
    expect(await screen.findByText('Level 92 Assassin')).toBeInTheDocument()
    expect(screen.getByAltText('Assassin')).toHaveAttribute('src', `${TREE_BASE}/art/assassin.webp`)
    fireEvent.click(screen.getByRole('tab', { name: 'Tree' }))
    await screen.findByText('Resonance')
    expect(container.querySelector(`img[src="${TREE_BASE}/art/resonance.webp"]`)).not.toBeNull()
    expect(container.innerHTML).not.toContain('poe.ninja')
  })

  it("holds the tree's space while it loads, so the panel opens at its final height", () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    show(withPassives())
    fireEvent.click(screen.getByRole('tab', { name: 'Tree' }))
    expect(screen.getByText('Loading the passive tree...').closest('.ssv-tree .ssv-tree-stage')).not.toBeNull()
  })
})

it('lists allocated keystones from the tree files, once each', () => {
  const key = (skill: number, name: string) => ({
    skill,
    name,
    icon: 'Art/2DArt/SkillIcons/passives/KeystoneNew.dds',
    stats: ['Does it'],
    group: 1,
    orbit: 0,
    orbitIndex: 0,
    isKeystone: true,
  }) // prettier-ignore
  const raw = {
    nodes: { 1: key(1, 'Zeal'), 2: key(2, 'Ash'), 3: key(3, 'Unused'), 4: key(4, 'Ash') },
    groups: [{ x: 0, y: 0, nodes: [1, 2, 3, 4] }],
    constants: { orbitRadii: [0], orbitAnglesByOrbit: [[0]] },
    classes: [],
    nodeOverlay: {},
    jewelSlots: [],
  } as unknown as RawTree
  const allocated = new Set([1, 2, 4, 999])
  expect(keystonesIn(buildModel(raw, 'Shadow1', allocated), allocated)).toEqual([
    { id: 2, name: 'Ash', icon: 'Art/2DArt/SkillIcons/passives/KeystoneNew.dds', stats: ['Does it'] },
    { id: 1, name: 'Zeal', icon: 'Art/2DArt/SkillIcons/passives/KeystoneNew.dds', stats: ['Does it'] },
  ])
})
