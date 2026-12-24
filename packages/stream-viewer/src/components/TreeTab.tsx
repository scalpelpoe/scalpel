import type { Keystone, Passives, SnapshotItem, StreamSnapshot } from '@scalpel/stream-contract'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type LoadedTree, loadTree, treeInMemory } from '../tree/load'
import { allocatedBounds, buildModel, hubBounds, type TNode, type TreeModel } from '../tree/model'
import { type Allocation, allocationOf, drawBelow, drawMark, drawNodes, drawRings, nodeText } from '../tree/scene'
import { ItemTooltip } from './ItemTooltip'
import { KeystoneArt, KeystoneList } from './KeystoneList'
import { TreeCanvas, type TreeCanvasHandle } from './TreeCanvas'

const KEYSTONE_ART = 'https://assets.poe.ninja/poe2/tree/passives/'

/** The allocated keystones as the hosted tree has them, so one added after this build of Scalpel
 *  still shows. */
export function keystonesIn(model: TreeModel, allocated: ReadonlySet<number>): Array<Keystone & { id: number }> {
  const found = new Map<string, Keystone & { id: number }>()
  for (const id of allocated) {
    const n = model.nodes.get(id)
    if (!n || n.kind !== 'keystone' || found.has(n.name)) continue
    const file = n.icon
      .split('/')
      .pop()
      ?.replace(/\.\w+$/, '')
      .toLowerCase()
    found.set(n.name, { id, name: n.name, icon: file ? `${KEYSTONE_ART}${file}.webp` : null, stats: n.stats })
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const KIND_LABEL: Partial<Record<TNode['kind'], string>> = {
  keystone: 'Keystone',
  notable: 'Notable passive',
  socket: 'Jewel socket',
}

function NodeCard({ node, allocation }: { node: TNode; allocation: Allocation }): JSX.Element {
  const jewel = allocation.all.has(node.id) ? allocation.jewels.get(node.id) : undefined
  if (jewel) return <ItemTooltip item={jewel.item} />
  const { name, stats } = nodeText(node, allocation)
  const set = allocation.sets.get(node.id)
  const about = [
    node.asc ? `${node.asc} passive` : KIND_LABEL[node.kind],
    set ? `Weapon set ${set} only` : null,
    allocation.all.has(node.id) ? null : 'Not allocated',
  ].filter(Boolean)
  return (
    <div className="ssv-node-card" role="tooltip">
      <div className="font-bold text-accent">{name}</div>
      {about.length > 0 && <div className="text-[10.5px] text-text-dim">{about.join(' · ')}</div>}
      {stats.length > 0 && (
        <div className="mt-1 text-[11px] text-text whitespace-pre-line">
          {stats.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}
    </div>
  )
}

function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Array<[T, string]>
  value: T
  onChange: (value: T) => void
}): JSX.Element {
  return (
    <div className="flex gap-1" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          className={`text-[11px] px-2 py-1 ${value === key ? '!bg-accent text-bg-solid' : 'text-text-dim'}`}
          onClick={() => onChange(key)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

type Focus = 'tree' | 'ascendancy'

function LoadedTreeView({
  tree,
  passives,
  jewels,
  onUnsupported,
}: {
  tree: LoadedTree
  passives: Passives
  jewels: SnapshotItem[]
  onUnsupported: () => void
}): JSX.Element {
  const [focus, setFocus] = useState<Focus>('tree')
  const [chosenSet, setMode] = useState(0)
  const [active, setActive] = useState<number | null>(null)
  /** The open card came from the keystone row, not from pointing at the tree. */
  const [listed, setListed] = useState(false)
  const [contexts, setContexts] = useState(0)
  const canvas = useRef<TreeCanvasHandle>(null)

  const allocation = useMemo(() => allocationOf(passives, jewels, tree.raw.jewelSlots), [passives, jewels, tree])
  const sets = passives.sets.map((ids, i) => [i + 1, ids.length] as const).filter(([, count]) => count > 0)
  // An update can empty the set in focus.
  const mode = sets.some(([set]) => set === chosenSet) ? chosenSet : 0
  const model = useMemo(() => buildModel(tree.raw, passives.classId, allocation.all), [tree, passives, allocation])
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new WebGL context needs its layers built again.
  const drawn = useMemo(
    () => ({
      below: drawBelow(model, tree.art, allocation, mode),
      nodes: drawNodes(model, tree.art, allocation, mode),
      rings: drawRings(model, tree.art, allocation),
    }),
    [model, tree, allocation, mode, contexts],
  )
  const keystones = useMemo(() => keystonesIn(model, allocation.all), [model, allocation])
  const showListed = (id: number): void => {
    setActive(id)
    setListed(true)
  }
  const node = active === null ? undefined : model.nodes.get(active)
  // biome-ignore lint/correctness/useExhaustiveDependencies: as above.
  const marks = useMemo(() => (node ? drawMark(node, '#f0e9dc') : null), [node, contexts])
  const layers = useMemo(() => ({ ...drawn, marks }), [drawn, marks])

  const hub = model.ascendancy ? hubBounds(model) : null
  const shown: Focus = hub ? focus : 'tree'
  const bounds = shown === 'ascendancy' && hub ? hub : allocatedBounds(model, allocation.all)
  const card = useMemo(() => (node ? <NodeCard node={node} allocation={allocation} /> : null), [node, allocation])

  return (
    <div className="ssv-tree">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {hub && (
          <Choice<Focus>
            label="View"
            options={[
              ['tree', 'Tree'],
              ['ascendancy', model.ascendancy ?? 'Ascendancy'],
            ]}
            value={shown}
            onChange={(next) => {
              setFocus(next)
              setActive(null)
              if (next === shown) canvas.current?.refit()
            }}
          />
        )}
        {sets.length > 0 && (
          <Choice<number>
            label="Weapon set"
            options={[[0, 'All'], ...sets.map(([set]): [number, string] => [set, `Set ${set}`])]}
            value={mode}
            onChange={setMode}
          />
        )}
      </div>
      <TreeCanvas
        key={contexts}
        handle={canvas}
        onLost={() => {
          setActive(null)
          setContexts((n) => n + 1)
        }}
        model={model}
        art={tree.art}
        layers={layers}
        bounds={bounds}
        view={`${passives.classId}:${shown}`}
        active={active}
        onActive={(id) => {
          setActive(id)
          setListed(false)
        }}
        docked={listed}
        card={card}
        onUnsupported={onUnsupported}
      />
      {keystones.length > 0 && (
        <div className="ssv-keystones" role="group" aria-label="Keystones">
          {keystones.map((k) => (
            <button
              key={k.id}
              type="button"
              className={`ssv-keystone ${active === k.id ? 'text-accent' : 'text-text-dim'}`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && showListed(k.id)}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
              onFocus={() => showListed(k.id)}
              onBlur={() => setActive(null)}
              onClick={() => showListed(k.id)}
            >
              <KeystoneArt icon={k.icon} size="w-5 h-5" />
              {k.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** The streamer's passive tree and ascendancy, with their keystones in a row under it. */
export function TreeTab({ snapshot, passives }: { snapshot: StreamSnapshot; passives: Passives }): JSX.Element {
  const [tree, setTree] = useState<LoadedTree | null>(treeInMemory)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadTree().then(
      (loaded) => {
        loaded.art.retryFailed()
        if (live) setTree(loaded)
      },
      () => live && setProblem("Couldn't load the passive tree right now."),
    )
    return () => {
      live = false
    }
  }, [])

  if (problem) {
    // Prefer the hosted tree's keystones: the snapshot's own list is as old as the streamer's Scalpel.
    const allocated = new Set([...passives.nodes, ...passives.sets.flat()])
    const keystones = tree
      ? keystonesIn(buildModel(tree.raw, passives.classId, allocated), allocated)
      : snapshot.keystones
    return (
      <>
        <div className="ssv-message">{problem}</div>
        <KeystoneList keystones={keystones} />
      </>
    )
  }
  if (!tree) {
    return (
      <div className="ssv-tree">
        <div className="ssv-tree-stage flex items-center justify-center">
          <div className="ssv-message">Loading the passive tree...</div>
        </div>
      </div>
    )
  }
  return (
    <LoadedTreeView
      tree={tree}
      passives={passives}
      jewels={snapshot.jewels}
      onUnsupported={() => setProblem("This browser can't draw the passive tree.")}
    />
  )
}
