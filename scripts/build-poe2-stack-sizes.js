#!/usr/bin/env node
/**
 * Build src/shared/data/items/stack-sizes-poe2.json, the largest stack of each
 * PoE2 Stackable Currency item, from RePoE-fork's base_items dataset.
 *
 * Usage:
 *   node scripts/build-poe2-stack-sizes.js
 */

const fs = require('node:fs')
const path = require('node:path')

const SRC_URL = 'https://repoe-fork.github.io/poe2/base_items.min.json'
const OUT = path.join(__dirname, '..', 'src', 'shared', 'data', 'items', 'stack-sizes-poe2.json')

;(async () => {
  const res = await fetch(SRC_URL)
  if (!res.ok) throw new Error(`fetch failed: ${SRC_URL} ${res.status}`)

  const sizes = {}
  for (const entry of Object.values(await res.json())) {
    if (entry.item_class !== 'StackableCurrency' || entry.release_state !== 'released') continue
    if (!entry.name || entry.name.startsWith('[DNT]')) continue
    const size = entry.properties?.stack_size
    // A few names have a second, unused entry with a smaller stack.
    if (size) sizes[entry.name] = Math.max(sizes[entry.name] ?? 0, size)
  }
  if (!sizes['Exalted Orb']) throw new Error('Exalted Orb is missing, so the source has changed shape')

  const sorted = Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => (a < b ? -1 : 1)))
  fs.writeFileSync(OUT, `${JSON.stringify(sorted, null, 2)}\n`)
  console.log(`wrote ${Object.keys(sorted).length} stack sizes to ${OUT}`)
})()
