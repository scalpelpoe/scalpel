// Builds web/public/tree: the passive tree files the Tree tab loads from live.scalpel.fourth.party.
//
// After GGG changes the tree or adds an ascendancy, run this and deploy the site. The Twitch
// extension and the Scalpel app hold no tree data, so neither needs a new version.
//
// Sources:
//   - tree data: Path of Building PoE2's TreeData/<version>/tree.json (MIT)
//   - art: PoB Redux's published copies of the tree sprite sheets (juddisjudd/pob-redux, MIT)
// The version is whatever Redux last published art for, so data and art always match.
//
// Output (gitignored): index.json names the current data and art files. Everything else is named
// by its content, so it can be cached for good.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ART_INDEX = 'https://raw.githubusercontent.com/juddisjudd/pob-redux/main/trees/poe2/art.json'
const ART_BASE = 'https://art.pobredux.com/tree'
const treeUrl = (version) =>
  `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/TreeData/${version}/tree.json`

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'tree')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The node fields src/tree/model.ts reads; the rest of PoB's export is dropped. */
const NODE_FIELDS = [
  'skill', 'name', 'icon', 'stats', 'group', 'orbit', 'orbitIndex', 'connections', 'isNotable', 'isKeystone',
  'isJewelSocket', 'isOnlyImage', 'isAscendancyStart', 'isSwitchable', 'containJewelSocket', 'ascendancyName',
  'classesStart', 'flavourText', 'aliasPassiveSocket', 'nodeOverlay', 'activeEffectImage', 'unlockConstraint',
  'variantRequirement', 'isHideConnection',
] // prettier-ignore

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url)
      if (res.ok) return Buffer.from(await res.arrayBuffer())
      if (res.status < 500 || attempt === 3) throw new Error(`${url} answered ${res.status}`)
    } catch (e) {
      if (attempt === 3 || String(e.message).includes('answered 4')) throw e
    }
  }
}

function trimTree(tree) {
  const nodes = {}
  for (const [id, node] of Object.entries(tree.nodes)) {
    const kept = {}
    for (const field of NODE_FIELDS) if (node[field] !== undefined) kept[field] = node[field]
    // Switchable nodes list what an ascendancy or class changes; attribute choices come with the character.
    if (node.isSwitchable && node.options && !Array.isArray(node.options)) kept.options = node.options
    nodes[id] = kept
  }
  return {
    nodes,
    groups: tree.groups.map((g) => g && { x: g.x, y: g.y, nodes: g.nodes }),
    constants: { orbitRadii: tree.constants.orbitRadii, orbitAnglesByOrbit: tree.constants.orbitAnglesByOrbit },
    classes: tree.classes.map((c) => ({ name: c.name, background: c.background, ascendancies: c.ascendancies })),
    nodeOverlay: tree.nodeOverlay,
    jewelSlots: tree.jewelSlots,
  }
}

const art = JSON.parse(await get(ART_INDEX))
const tree = JSON.parse(await get(treeUrl(art.version)))
if (!tree.nodes || !tree.classes?.length || !tree.jewelSlots?.length) throw new Error('the tree format changed')

// Point the manifest at content-named files.
const prefix = `TreeData/${art.version}/web/`
const wanted = new Map()
const hosted = (file) => {
  const entry = art.files[file.slice(prefix.length)]
  if (!file.startsWith(prefix) || !entry) throw new Error(`no published art for ${file}`)
  const name = `${entry.hash}.${file.split('.').pop()}`
  wanted.set(name, entry)
  return `art/${name}`
}
const rects = (section) =>
  Object.fromEntries(
    Object.entries(section ?? {}).map(([name, r]) => [
      name,
      { file: hosted(r.file), x: r.x, y: r.y, w: r.w, h: r.h, ow: r.ow, ...(r.round ? { round: true } : {}) },
    ]),
  )
const manifest = { assets: rects(art.manifest.assets), disabled: rects(art.manifest.disabled), lods: {} }
for (const [file, lods] of Object.entries(art.manifest.lods ?? {})) {
  manifest.lods[hosted(file)] = lods.map((l) => ({ file: hosted(l.file), scale: l.scale }))
}

// Someone with the tree open during a deploy still loads art from the version before it, so one
// earlier generation stays when this folder has it.
const readJson = (name) => (existsSync(join(out, name)) ? JSON.parse(readFileSync(join(out, name), 'utf8')) : null)
const last = readJson('index.json')
const artOf = (name) => Object.values(readJson(name) ?? {}).flatMap((section) =>
  Object.entries(section).flatMap(([key, v]) => (Array.isArray(v) ? [key, ...v.map((l) => l.file)] : [v.file])),
) // prettier-ignore

mkdirSync(join(out, 'art'), { recursive: true })
const queue = [...wanted].filter(([name, entry]) => {
  const path = join(out, 'art', name)
  return !existsSync(path) || sha256(readFileSync(path)) !== entry.hash
})
const total = queue.length
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [name, entry] = next
      const bytes = await get(`${ART_BASE}/${name}`)
      if (sha256(bytes) !== entry.hash) throw new Error(`${name} does not match its hash`)
      writeFileSync(join(out, 'art', name), bytes)
    }
  }),
)

// Small pictures for outside the tree: a portrait per class and an icon per keystone, cut from the
// sheets above. poe.ninja has both, but refuses requests from other sites.
const PICTURE_PX = 128
/** The part of a class plate that frames its figure: half its width, a little above the middle. */
const PORTRAIT_CROP = { left: 0.25, top: 0.15, size: 0.5 }
async function picture(asset, crop = { left: 0, top: 0, size: 1 }) {
  const r = manifest.assets[asset]
  if (!r) return null
  const bytes = await sharp(join(out, r.file))
    .extract({
      left: Math.round(r.x + r.w * crop.left),
      top: Math.round(r.y + r.h * crop.top),
      width: Math.round(r.w * crop.size),
      height: Math.round(r.h * crop.size),
    })
    .resize(PICTURE_PX, PICTURE_PX)
    .webp({ quality: 85 })
    .toBuffer()
  const file = `art/${sha256(bytes)}.webp`
  writeFileSync(join(out, file), bytes)
  return file
}
const images = { classes: {}, keystones: {} }
for (const c of tree.classes.flatMap((c) => [c, ...c.ascendancies])) {
  const file = c.background && (await picture(c.background.image, PORTRAIT_CROP))
  if (file) images.classes[c.name] = file
  else console.warn(`${c.name} has no portrait art`)
}
for (const n of Object.values(tree.nodes)) {
  if (!n.isKeystone) continue
  // The viewer looks these up with iconKey (src/tree/use-tree-index.ts).
  const key = n.icon.slice(n.icon.lastIndexOf('/') + 1).replace(/\.\w+$/, '').toLowerCase()
  const file = await picture(n.icon)
  if (file) images.keystones[key] = file
}
const picturesOf = (i) => Object.values(i ?? {}).flatMap((byName) => Object.values(byName))

const write = (kind, value) => {
  const json = JSON.stringify(value)
  const name = `${kind}.${sha256(json).slice(0, 16)}.json`
  writeFileSync(join(out, name), json)
  return name
}
/** GGG's class id -> the name to show, for ids this build of Scalpel may not know yet. */
const classes = {}
for (const c of tree.classes) {
  classes[c.name] = c.name
  for (const a of c.ascendancies) classes[a.internalId] = a.name
}
const files = { data: write('data', trimTree(tree)), art: write('art', manifest) }
const same =
  last?.data === files.data && last?.art === files.art && JSON.stringify(last.images) === JSON.stringify(images)
const previous = (same ? last.previous : last && { data: last.data, art: last.art, images: last.images }) ?? null
const index = { schema: 1, version: art.version, ...files, classes, images, previous }
const keep = new Set([files.data, files.art, previous?.data, previous?.art])
const keepArt = new Set([
  ...wanted.keys(),
  ...[...picturesOf(images), ...(previous ? [...artOf(previous.art), ...picturesOf(previous.images)] : [])].map((f) =>
    f.slice('art/'.length),
  ),
])
for (const name of readdirSync(out)) if (/^(data|art)\.[0-9a-f]+\.json$/.test(name) && !keep.has(name)) rmSync(join(out, name))
for (const name of readdirSync(join(out, 'art'))) if (!keepArt.has(name)) rmSync(join(out, 'art', name))
writeFileSync(join(out, 'index.json'), `${JSON.stringify(index, null, 2)}\n`)

const missing = Object.values(tree.nodes).filter((n) => n.icon && !n.isOnlyImage && !n.classesStart && !manifest.assets[n.icon])
if (missing.length) console.warn(`${missing.length} nodes have no icon art, e.g. ${missing[0].icon}`)
console.log(`tree ${art.version}: ${Object.keys(tree.nodes).length} nodes, ${wanted.size} art files (${total} downloaded)`)
