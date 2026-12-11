import type { PoeItem } from '@shared/types'
import ringAffixes from './ring-affixes.json'

// Beta's text importer picks the first base named Two-Stone Ring. Its native
// item format distinguishes all three variants and stores each roll explicitly.
const twoStoneBases: Record<string, string> = {
  'Fire and Lightning': 'Metadata/Items/Rings/Ring12',
  'Cold and Lightning': 'Metadata/Items/Rings/Ring13',
  'Fire and Cold': 'Metadata/Items/Rings/Ring14',
}

function twoStonePayload(text: string): string {
  const [header, ...sections] = text.split('\n--------\n')
  const [itemClass, rarityLine = '', ...names] = header.split('\n')
  const rarity = rarityLine.slice('Rarity: '.length).toLowerCase()
  if (itemClass !== 'Item Class: Rings' || !['normal', 'rare', 'magic'].includes(rarity)) return text
  const baseName = names.at(-1) ?? ''
  if (baseName !== 'Two-Stone Ring' && !(rarity === 'magic' && /\bTwo-Stone Ring\b/.test(baseName))) return text

  let base: string | undefined
  let implicitRoll = 0
  let itemLevel = 0
  const mods = []
  for (const section of sections) {
    if (/^Requirements:\n(?:(?:Level|Str|Dex|Int): \d+\n?)+$/.test(section)) continue
    if (/^Item Level: \d+$/.test(section)) {
      itemLevel = Number(section.slice('Item Level: '.length))
      continue
    }
    const implicit =
      /^(?:\{ Implicit Modifier(?: — [^}\n]+)? \}\n)?\+(\d+)(?:\(12-16\))?% to (Fire and Cold|Fire and Lightning|Cold and Lightning) Resistances(?: \(implicit\))?$/.exec(
        section,
      )
    if (implicit && !base && (section.startsWith('{') || section.endsWith(' (implicit)'))) {
      base = twoStoneBases[implicit[2]]
      implicitRoll = Number(implicit[1])
      if (implicitRoll < 12 || implicitRoll > 16) return text
      continue
    }
    // Preserve the entire advanced copy for beta's importer when it contains
    // other metadata (influences, enchants, special affixes, quality, etc.).
    for (const block of section.split(/\n(?=\{)/)) {
      const match = /^\{ (Prefix|Suffix) Modifier "([^"\n]+)" \(Tier: \d+\)(?: — [^}\n]+)? \}\n([\s\S]+)$/.exec(block)
      if (!match) return text
      const values: number[] = []
      const signature = match[3].replace(
        /(\d+(?:\.\d+)?)(?:\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\))?/g,
        (_, roll: string, low = roll, high = roll) => {
          values.push(Number(roll))
          if (Number(roll) < Number(low) || Number(roll) > Number(high)) return '?'
          return '#(' + low + '-' + high + ')'
        },
      )
      const registry: Record<string, string> = ringAffixes
      const key = registry[[match[1], match[2], signature].join('|')]
      if (!key) return text
      mods.push({ k: key, v: values, f: [], p: null })
    }
  }
  if (!base || !itemLevel) return text
  return JSON.stringify({
    i: base,
    m: mods,
    ip: [[implicitRoll]],
    l: itemLevel,
    r: rarity,
    ns: null,
    s: [],
    q: 0,
    qt: null,
    if: [],
    e: [],
    p: {},
    di: [],
    ig: 0,
    ms: 0,
    f: ['a'],
    pt: null,
    id: null,
  })
}

// Classes Craft of Exile can craft. Maps, waystones, tablets, heist items and
// relics also carry an item level and affix headers, but beta can't import them.
const craftableClasses = new Set([
  // armour + offhands
  'Helmets',
  'Body Armours',
  'Gloves',
  'Boots',
  'Shields',
  'Tower Shields',
  'Crest Shields',
  'Targes',
  'Bucklers',
  'Foci',
  'Quivers',
  // accessories
  'Amulets',
  'Rings',
  'Belts',
  // weapons
  'Bows',
  'Claws',
  'Crossbows',
  'Daggers',
  'Flails',
  'One Hand Axes',
  'One Hand Maces',
  'One Hand Swords',
  'Quarterstaves',
  'Rune Daggers',
  'Sceptres',
  'Spears',
  'Staves',
  'Talismans',
  'Thrusting One Hand Swords',
  'Traps',
  'Two Hand Axes',
  'Two Hand Maces',
  'Two Hand Swords',
  'Wands',
  'Warstaves',
  // jewels + flasks
  'Jewels',
  'Abyss Jewels',
  'Life Flasks',
  'Mana Flasks',
  'Hybrid Flasks',
  'Utility Flasks',
  'Charms',
])

/** Import the captured item, including advanced fields omitted by the price filters. */
export function craftOfExileUrl(item: PoeItem, game: 1 | 2): string | undefined {
  if (!item.originalItemText || !item.identified || !item.baseType || item.itemLevel < 1) return undefined
  if (!craftableClasses.has(item.itemClass)) return undefined
  if (!['Normal', 'Magic', 'Rare'].includes(item.rarity)) return undefined

  const text = item.originalItemText.replace(/\r\n?/g, '\n').trim()
  if (!/^Rarity: (Normal|Magic|Rare)$/m.test(text) || !/^Item Level: \d+$/m.test(text)) return undefined
  if (item.rarity !== 'Normal' && !/^\{ .*Modifier\b.*\}$/m.test(text)) return undefined

  const payload = game === 1 ? twoStonePayload(text) : text
  return `https://beta.craftofexile.com/?game=poe${game}&eimport=${encodeURIComponent(payload)}`
}
