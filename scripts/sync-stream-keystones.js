// Refresh Scalpel Stream's PoE2 keystone table from Path of Building's passive tree
// export (PathOfBuildingCommunity/PathOfBuilding-PoE2, MIT).
//
// GGG's character API lists allocated passives by node id only. This table turns the
// ids that are keystones into what the stream viewer shows: name, stat lines and art.
// The art path is the tree icon's file name, lower-cased, as poe.ninja's tree assets
// name it (assets.poe.ninja is the only tree-art host the viewer may load from).
//
// Usage:
//   node scripts/sync-stream-keystones.js                  -- fetch the tree from GitHub
//   node scripts/sync-stream-keystones.js <tree.json|url>  -- a local checkout or another version
//
// Writes: src/shared/data/stream/keystones-poe2.json
const fs = require('node:fs')
const path = require('node:path')

const TREE_VERSION = '0_5'
const DEFAULT_SOURCE = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/TreeData/${TREE_VERSION}/tree.json`
const OUT = path.join(__dirname, '..', 'src', 'shared', 'data', 'stream', 'keystones-poe2.json')

async function readTree(source) {
  if (/^https?:\/\//.test(source)) {
    const res = await fetch(source)
    if (!res.ok) throw new Error(`${source} answered ${res.status}`)
    return res.json()
  }
  return JSON.parse(fs.readFileSync(source, 'utf8'))
}

function artPath(icon) {
  const file = String(icon).split('/').pop().replace(/\.dds$/i, '').toLowerCase()
  return file ? `passives/${file}.webp` : null
}

async function main() {
  const source = process.argv[2] || DEFAULT_SOURCE
  const tree = await readTree(source)
  const keystones = {}
  for (const [id, node] of Object.entries(tree.nodes ?? {})) {
    if (!node || node.isKeystone !== true || !node.name) continue
    keystones[id] = {
      name: node.name,
      icon: node.icon ? artPath(node.icon) : null,
      stats: Array.isArray(node.stats) ? node.stats.filter((s) => typeof s === 'string') : [],
    }
  }
  const count = Object.keys(keystones).length
  if (count === 0) throw new Error('no keystones found: the tree format changed')
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, `${JSON.stringify({ tree: TREE_VERSION, keystones }, null, 2)}\n`)
  console.log(`wrote ${count} keystones to ${path.relative(process.cwd(), OUT)}`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
