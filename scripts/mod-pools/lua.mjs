// Readers for the few shapes of Path of Building Lua we need. Nothing is executed.

const HEADERS = [
  'Allow Duplicate Variants',
  'Base Implicits',
  'Base Type Id',
  'Crafted',
  'Energy Shield',
  'Has Alt Variant',
  'Has Alt Variant Two',
  'Has Alt Variant Three',
  'Implicits',
  'Item Class',
  'Item Level',
  'League',
  'LevelReq',
  'Limited to',
  'Radius',
  'Rarity',
  'Selected Alt Variant',
  'Selected Alt Variant Two',
  'Selected Alt Variant Three',
  'Selected Variant',
  'Selected Variant Group',
  'Selected Version',
  'Sockets',
  'Source',
  'Suffix',
  'Talisman Tier',
  'Upgrade',
  'Variant',
  'Version',
]
const HEADER = new RegExp(`^(${HEADERS.join('|')}):`)
// `[5,5]` or `[5,6],[7,9]` at the end of a mod id; upstream sometimes closes one with `[`.
const ROLL_OVERRIDES = /(,?\[-?\d[-\d.,]*[\][])+$/

/** @returns {{name: string, base: string, lines: string[]}[]} */
export function parseUniques(lua) {
  return [...lua.matchAll(/\[\[([\s\S]*?)\]\]/g)].map(([, block]) => {
    const [name, base, ...lines] = block
      .split('\n')
      .map((line) => line.replace(/\{[^}]*\}/g, '').trim().replace(ROLL_OVERRIDES, ''))
      .filter((line) => line && !HEADER.test(line))
    return { name, base, lines }
  })
}

/** @returns {Map<string, number[]>} mod id to its trade hashes */
export function parseModHashes(lua) {
  const out = new Map()
  for (const line of lua.split('\n')) {
    const id = /^\s*\["([^"]+)"\]\s*=/.exec(line)
    const start = line.indexOf('tradeHashes = {')
    if (!id || start < 0) continue
    const hashes = [...line.slice(start).matchAll(/\[(\d+)\] = \{/g)].map((m) => Number(m[1]))
    if (hashes.length) out.set(id[1], hashes)
  }
  return out
}

/**
 * Essences and liquid emotions: the mods each adds, by item class or jewel.
 * @returns {{name: string, radiusJewel: boolean, mods: Record<string, string[]>}[]}
 */
export function parseCrafts(lua) {
  return lua.split('\n').flatMap((line) => {
    const craft = /name = "([^"]+)".*?\bmods = \{(.*)/.exec(line)
    if (!craft) return []
    // ["Helmet"] = "Mod" or ["Ruby"] = {["Prefix"] = "Mod", ["Suffix"] = "Mod", }
    const slots = [...craft[2].matchAll(/\["([^"]+)"\] = ("[^"]*"|\{[^{}]*\})/g)]
    const mods = slots.map(([, slot, value]) => [slot, [...value.matchAll(/(?:^|= )"([^"]+)"/g)].map(([, id]) => id)])
    return [{ name: craft[1], radiusJewel: line.includes('radiusJewel = true'), mods: Object.fromEntries(mods) }]
  })
}

const STRING = String.raw`"(?:[^"\\]|\\.)*"`
const STRING_LIST = new RegExp(String.raw`\[(${STRING})\]\s*=\s*\{((?:\s*${STRING}\s*,?)*)\s*\}`, 'g')

function unquote(literal) {
  return literal.slice(1, -1).replace(/\\(.)/g, (_, char) => (char === 'n' ? '\n' : char))
}

/** @returns {Map<string, string[]>} for `["name"] = { "line", ... }` tables */
export function parseStringLists(lua) {
  const out = new Map()
  for (const [, key, body] of lua.matchAll(STRING_LIST)) {
    out.set(unquote(key), [...body.matchAll(new RegExp(STRING, 'g'))].map(([s]) => unquote(s)))
  }
  return out
}
