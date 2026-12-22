/** A rune (or soul core) sitting in a PoE2 trade listing's socket. Mod lines are
 *  token-stripped but keep their slot labels, since one rune carries the effect
 *  for every slot it can go in. */
export interface SocketedRune {
  name: string
  icon?: string
  socketedIcon?: string
  mods: string[]
  bondedMods: string[]
}

const WANDS_STAVES = ['Wands', 'Staves']
const MARTIAL = [
  'Bows',
  'Claws',
  'Crossbows',
  'Daggers',
  'Flails',
  'One Hand Axes',
  'One Hand Maces',
  'One Hand Swords',
  'Quarterstaves',
  'Spears',
  'Talismans',
  'Traps',
  'Two Hand Axes',
  'Two Hand Maces',
  'Two Hand Swords',
]
const WEAPONS = [...MARTIAL, ...WANDS_STAVES, 'Sceptres']
const SHIELDS = ['Shields', 'Tower Shields', 'Crest Shields', 'Targes']
const ARMOUR = ['Helmets', 'Body Armours', 'Gloves', 'Boots', ...SHIELDS, 'Bucklers', 'Foci']

const NOUNS: Record<string, string[]> = {
  axe: ['One Hand Axes', 'Two Hand Axes'],
  mace: ['One Hand Maces', 'Two Hand Maces'],
  sword: ['One Hand Swords', 'Two Hand Swords'],
  bow: ['Bows'],
  crossbow: ['Crossbows'],
  claw: ['Claws'],
  dagger: ['Daggers'],
  flail: ['Flails'],
  spear: ['Spears'],
  talisman: ['Talismans'],
  trap: ['Traps'],
  quarterstaff: ['Quarterstaves'],
  wand: ['Wands'],
  staff: ['Staves'],
  sceptre: ['Sceptres'],
  helmet: ['Helmets'],
  glove: ['Gloves'],
  boot: ['Boots'],
  shield: SHIELDS,
  buckler: ['Bucklers'],
  focus: ['Foci'],
}

/** Anything outside this vocabulary makes the text before a colon ordinary mod text. */
const SLOT_WORD =
  /^(martial|caster|weapons?|one|two|hand(ed)?|axes?|maces?|swords?|bows?|crossbows?|claws?|daggers?|flails?|spears?|talismans?|traps?|quarterstaff|quarterstaves|wands?|staff|staves|sceptres?|body|armours?|helmets?|gloves?|boots?|shields?|bucklers?|focus|foci|or|and)$/

function labelWords(label: string): string[] {
  return label
    .toLowerCase()
    .split(/[\s,-]+/)
    .filter(Boolean)
}

function isSlotLabel(label: string): boolean {
  const words = labelWords(label)
  return words.every((w) => SLOT_WORD.test(w)) && words.some((w) => w !== 'or' && w !== 'and')
}

function singular(word: string): string {
  if (word === 'staves') return 'staff'
  if (word === 'quarterstaves') return 'quarterstaff'
  if (word === 'foci' || word === 'focus') return 'focus'
  return word.replace(/s$/, '')
}

function labelClasses(label: string): Set<string> {
  const words = labelWords(label).map(singular)
  // Plain "Armour" means every armour slot, but not when it is part of a longer label.
  if (words.length === 1 && words[0] === 'armour') return new Set(ARMOUR)
  const classes: string[] = []
  let hands = ''
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if ((word === 'one' || word === 'two') && words[i + 1]?.startsWith('hand')) {
      hands = word === 'one' ? 'One Hand ' : 'Two Hand '
      i++
      continue
    }
    let found: string[] = []
    if (word === 'martial' || word === 'caster') {
      found = word === 'martial' ? MARTIAL : WANDS_STAVES
      if (words[i + 1] === 'weapon') i++
    } else if (word === 'weapon') found = WEAPONS
    else if (word === 'body' && words[i + 1] === 'armour') {
      found = ['Body Armours']
      i++
    } else found = NOUNS[word] ?? []
    classes.push(...(hands ? found.filter((c) => c.startsWith(hands)) : found))
    hands = ''
  }
  return new Set(classes)
}

/** The effect lines of a rune that apply to an item of this class, labels removed.
 *  Falls back to every line, labelled, when none apply so the tooltip is never blank. */
export function runeModsForClass(lines: string[], itemClass: string): string[] {
  const parsed: Array<{ label?: string; text: string }> = []
  let heading: string | undefined
  for (const line of lines) {
    const colon = line.indexOf(':')
    const label = colon > 0 ? line.slice(0, colon).trim() : ''
    const rest = line.slice(colon + 1).trim()
    if (label.toLowerCase() === 'bonded' && !rest) continue
    if (label && isSlotLabel(label)) {
      // "Label: text" covers its own line only; a bare "Label:" heads the lines below.
      heading = rest ? undefined : label
      if (rest) parsed.push({ label, text: rest })
      continue
    }
    parsed.push({ label: heading, text: line })
  }
  const matched = parsed.filter((p) => !p.label || labelClasses(p.label).has(itemClass))
  if (matched.length > 0) return matched.map((p) => p.text)
  return parsed.map((p) => (p.label ? `${p.label}: ${p.text}` : p.text))
}
