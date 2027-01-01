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
/** How many of the next lines are implicits, when a header says it. It counts those of old versions too. */
const implicitsIn = (header) => {
  const count = /^Implicits: (\d+)/.exec(header)?.[1]
  return count === undefined ? undefined : Number(count)
}
// `[5,5]` or `[5,6],[7,9]` at the end of a mod id; upstream sometimes closes one with `[`.
const ROLL_OVERRIDES = /(,?\[-?\d[-\d.,]*[\][])+$/

/**
 * `implicits` are the lines that the block counts as such. They are in `lines` too.
 * @returns {{name: string, base: string, lines: string[], implicits: string[]}[]}
 */
export function parseUniques(lua) {
  return [...lua.matchAll(/\[\[([\s\S]*?)\]\]/g)].map(([, block]) => {
    const texts = []
    const implicits = []
    let implicitsLeft = 0
    for (const line of block.split('\n')) {
      const text = line
        .replace(/\{[^}]*\}/g, '')
        .trim()
        .replace(ROLL_OVERRIDES, '')
      if (!text) continue
      if (HEADER.test(text)) {
        implicitsLeft = implicitsIn(text) ?? implicitsLeft
        continue
      }
      texts.push(text)
      if (implicitsLeft > 0) {
        implicitsLeft--
        implicits.push(text)
      }
    }
    const [name, base, ...lines] = texts
    return { name, base, lines, implicits }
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
    out.set(
      unquote(key),
      [...body.matchAll(new RegExp(STRING, 'g'))].map(([s]) => unquote(s)),
    )
  }
  return out
}

const TAGS = /\{([^{}:]*)(?::([^{}]*))?\}/g
const numbersOf = (list) => (list ?? '').split(',').map(Number)
/** "Pre 3.25.0", "Armour (Pre 3.14)", "Pre 3.26 Crit Chance", and a few times "Pre.3.19.0" or only "3.19.0" */
const IS_OLD = /\bPre[ .]\d|^\d+\.\d/

/** The numbers, from 1, of the versions or variants that still drop. Without a word on it, the last one is today's. */
function currentOf(names) {
  const current = names.flatMap((name, i) => (IS_OLD.test(name) ? [] : [i + 1]))
  return new Set(current.length ? current : [names.length])
}

/**
 * The uniques as they drop today, one for each block, for their rolls. `variants` of a line are those it is only in, or
 * null. An item has one variant of each group, and `groups` are those that the line's variants are in, or null. `isImplicit` is what the block says of it. `override` has the roll to take in place of the mod's own, as the block
 * writes it, or null.
 *
 * @returns {{name: string, hasBaseImplicits: boolean,
 *   lines: {text: string, isImplicit: boolean, override: string | null, variants: number[] | null, groups: number[] | null}[],
 *   variants: number[]}[]} where the last `variants` are all that drop
 */
export function parseCurrentUniques(lua) {
  return [...lua.matchAll(/\[\[([\s\S]*?)\]\]/g)].flatMap(([, block]) => {
    const rows = block.split('\n').map((line) => line.trim())
    const namesOf = (header) =>
      rows.flatMap((row) => (row.startsWith(`${header}: `) ? [row.slice(header.length + 2)] : []))
    const versions = currentOf(namesOf('Version'))
    const variants = currentOf(namesOf('Variant'))
    let name
    let implicitsLeft = 0
    const lines = []
    for (const row of rows) {
      const tags = new Map([...row.matchAll(TAGS)].map(([, tag, value]) => [tag, value]))
      const bare = row.replace(TAGS, '').trim()
      const text = bare.replace(ROLL_OVERRIDES, '')
      if (!text) continue
      if (HEADER.test(text)) {
        implicitsLeft = implicitsIn(text) ?? implicitsLeft
        continue
      }
      if (name === undefined) {
        name = text
        continue
      }
      const isImplicit = implicitsLeft > 0
      if (isImplicit) implicitsLeft--
      if (tags.has('version') && !numbersOf(tags.get('version')).some((at) => versions.has(at))) continue
      const own = tags.has('variant') ? numbersOf(tags.get('variant')).filter((at) => variants.has(at)) : null
      if (own && !own.length) continue
      lines.push({
        text,
        isImplicit,
        override: bare.slice(text.length) || null,
        variants: own,
        groups: tags.has('group') ? numbersOf(tags.get('group')) : null,
      })
    }
    if (name === undefined) return []
    return [{ name, hasBaseImplicits: !rows.includes('Base Implicits: false'), lines, variants: [...variants] }]
  })
}
