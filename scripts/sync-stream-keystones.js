// Refresh Scalpel Stream's PoE2 keystone table from GGG's own passive tree export
// (grindinggear/poe2-skilltree-export). Bump TREE_VERSION to the matching tag after a
// patch that changes the tree.
//
// GGG's character API lists allocated passives by node id only. This table turns the
// ids that are keystones into what the stream viewer shows: name, stat lines and art.
// The art path is the tree icon's file name, lower-cased, as poe.ninja's tree assets
// name it (assets.poe.ninja is the only tree-art host the viewer may load from).
// Art poe.ninja does not serve is written as null; the viewer then shows the text alone.
//
// Usage:
//   node scripts/sync-stream-keystones.js                  -- fetch the tree from GitHub
//   node scripts/sync-stream-keystones.js <data.json|url>  -- a local checkout or another version
//
// Writes: src/shared/data/stream/keystones-poe2.json
const fs = require('node:fs')
const path = require('node:path')

const TREE_VERSION = '1.0.0'
const DEFAULT_SOURCE = `https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/${TREE_VERSION}/data.json`
const ART_BASE = 'https://assets.poe.ninja/poe2/tree/'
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
  const file = String(icon).split('/').pop().replace(/\.\w+$/, '').toLowerCase()
  return file ? `passives/${file}.webp` : null
}

async function servedArt(icon) {
  const art = icon ? artPath(icon) : null
  if (!art) return null
  const res = await fetch(ART_BASE + art, { method: 'HEAD' })
  if (res.ok) return art
  if (res.status !== 404) throw new Error(`${ART_BASE}${art} answered ${res.status}`)
  console.warn(`no art for ${art}`)
  return null
}

/** "[EnergyShield|Energy Shield]" -> "Energy Shield", "[Spirit]" -> "Spirit"; one entry per line. */
function statLines(stats) {
  return (Array.isArray(stats) ? stats : [])
    .filter((s) => typeof s === 'string')
    .flatMap((s) => s.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').split('\n'))
    .map((s) => s.trim())
    .filter(Boolean)
}

async function main() {
  const source = process.argv[2] || DEFAULT_SOURCE
  const tree = await readTree(source)
  const keystones = {}
  for (const node of Object.values(tree.nodes ?? {})) {
    if (!node || node.isKeystone !== true || !node.name || node.skill == null) continue
    keystones[node.skill] = {
      name: node.name,
      icon: await servedArt(node.icon),
      stats: statLines(node.stats),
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
