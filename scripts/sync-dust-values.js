// Refresh PoE1 Thaumaturgic Dust base values from deronek/poe-disenchant-tool (MIT),
// which tracks GGG's per-unique disenchant values each league.
//
// Upstream ships a JS module; we parse it as text and never evaluate it.
// dustValIlvl84 is the ilvl-84, 0-quality yield, i.e. base * 125 * 20, so the
// base we store is dustValIlvl84 / 2500 (see calcDust in src/renderer/src/shared/dust.ts).
//
// Writes:
//   src/shared/data/economy/dust-values.json  -- upstream order; our extra entries kept
//   src/shared/data/items/unique-info.json    -- adds newly seen uniques under their base
const fs = require('node:fs')
const path = require('node:path')

const URL = 'https://raw.githubusercontent.com/deronek/poe-disenchant-tool/main/data/dust/poe-dust.js'
const DATA = path.join(__dirname, '..', 'src', 'shared', 'data')
const DUST_PATH = path.join(DATA, 'economy', 'dust-values.json')
const UNIQUES_PATH = path.join(DATA, 'items', 'unique-info.json')
const ENTRY_RE = /name:\s*"([^"]*)",\s*baseType:\s*"([^"]*)",\s*dustValIlvl84:\s*(\d+)/g
// Upstream entries whose baseType is a slot/class rather than a real base type.
// They keep their dust value but are not filed under a base in unique-info.json.
const NOT_A_BASE = new Set(['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Ring', 'Amulet', 'Belt', 'Jewel'])

function parse(src) {
  const entries = []
  let m
  while ((m = ENTRY_RE.exec(src))) {
    entries.push({ name: m[1], baseType: m[2], base: Math.round((Number(m[3]) / 2500) * 10000) / 10000 })
  }
  return entries
}

async function main() {
  console.log(`Fetching ${URL} ...`)
  const res = await fetch(URL)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
  const entries = parse(await res.text())
  if (entries.length < 1000) throw new Error(`parsed only ${entries.length} entries; upstream format changed?`)

  const oldDust = JSON.parse(fs.readFileSync(DUST_PATH, 'utf-8'))
  const dust = {}
  for (const e of entries) dust[e.name] = e.base
  const kept = Object.keys(oldDust).filter((n) => !(n in dust))
  for (const n of kept) dust[n] = oldDust[n]
  const added = entries.filter((e) => !(e.name in oldDust)).map((e) => e.name)
  const changed = entries.filter((e) => e.name in oldDust && Math.abs(oldDust[e.name] - e.base) > 0.005)
  fs.writeFileSync(DUST_PATH, JSON.stringify(dust, null, 2) + '\n', 'utf-8')

  const uniques = JSON.parse(fs.readFileSync(UNIQUES_PATH, 'utf-8'))
  const known = new Set(Object.values(uniques).flat())
  const filed = []
  const unfiled = []
  for (const e of entries) {
    if (known.has(e.name)) continue
    if (NOT_A_BASE.has(e.baseType)) {
      unfiled.push(`${e.name} (${e.baseType})`)
      continue
    }
    ;(uniques[e.baseType] ??= []).push(e.name)
    filed.push(`${e.name} -> ${e.baseType}`)
  }
  const sorted = {}
  for (const base of Object.keys(uniques).sort((a, b) => a.localeCompare(b))) {
    sorted[base] = [...uniques[base]].sort((a, b) => a.localeCompare(b))
  }
  fs.writeFileSync(UNIQUES_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf-8')

  console.log(`dust-values.json: ${entries.length} upstream, ${kept.length} kept local-only, ${added.length} added, ${changed.length} changed`)
  for (const n of added) console.log(`  + ${n}`)
  for (const e of changed) console.log(`  ~ ${e.name} ${oldDust[e.name]} -> ${e.base}`)
  console.log(`unique-info.json: ${filed.length} filed`)
  for (const f of filed) console.log(`  + ${f}`)
  if (unfiled.length) console.log(`  not filed (no concrete base): ${unfiled.join(', ')}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
