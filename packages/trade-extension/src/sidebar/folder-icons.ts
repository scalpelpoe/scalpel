import { assetUrl } from '../asset-url'
import type { Game } from '../site/location'

/**
 * Folder icon keys. The keys are Better Trading's (its PNG file names in
 * src/assets/folder-icons), so `icn` values in imported backups resolve unchanged.
 */
export interface AscendancyGroup {
  cls: string
  icons: string[]
}

export const POE1_ITEM_ICONS = [
  'alchemy',
  'chaos',
  'exalt',
  'divine',
  'mirror',
  'card',
  'essence',
  'fossil',
  'map',
  'scarab',
]

export const POE1_ASCENDANCIES: AscendancyGroup[] = [
  { cls: 'Duelist', icons: ['slayer', 'gladiator', 'champion'] },
  { cls: 'Shadow', icons: ['assassin', 'saboteur', 'trickster'] },
  { cls: 'Marauder', icons: ['juggernaut', 'berserker', 'chieftain'] },
  { cls: 'Witch', icons: ['necromancer', 'elementalist', 'occultist'] },
  { cls: 'Ranger', icons: ['deadeye', 'raider', 'pathfinder'] },
  { cls: 'Templar', icons: ['guardian', 'hierophant', 'inquisitor'] },
  { cls: 'Scion', icons: ['ascendant'] },
]

export const POE2_ITEM_ICONS = [
  'poe2-alchemy',
  'poe2-annul',
  'poe2-artificer',
  'poe2-augment',
  'poe2-chance',
  'poe2-chaos',
  'poe2-divine',
  'poe2-essence',
  'poe2-exalt',
  'poe2-gemcutter',
  'poe2-glassblower',
  'poe2-mirror',
  'poe2-regal',
  'poe2-rune',
  'poe2-transmute',
  'poe2-vaal',
  'poe2-waystone',
  'poe2-wisdom',
]

export const POE2_ASCENDANCIES: AscendancyGroup[] = [
  { cls: 'Warrior', icons: ['poe2-titan', 'poe2-warbringer', 'poe2-smith-of-kitava'] },
  { cls: 'Sorceress', icons: ['poe2-chronomancer', 'poe2-stormweaver', 'poe2-disciple-of-varashta'] },
  { cls: 'Ranger', icons: ['poe2-deadeye', 'poe2-pathfinder'] },
  { cls: 'Huntress', icons: ['poe2-ritualist', 'poe2-amazon', 'poe2-spirit-walker'] },
  { cls: 'Monk', icons: ['poe2-invoker', 'poe2-acolyte-of-chayula', 'poe2-martial-artist'] },
  { cls: 'Mercenary', icons: ['poe2-witch-hunter', 'poe2-gemling-legionnaire', 'poe2-tactician'] },
  { cls: 'Witch', icons: ['poe2-infernalist', 'poe2-blood-mage', 'poe2-lich'] },
]

/** PoE2 1.0 ascendancies with no Better Trading art: drawn as a class-colored glyph instead. */
export const GLYPH_ICONS: Record<string, { initials: string; cls: string }> = {
  'poe2-disciple-of-varashta': { initials: 'DV', cls: 'Sorceress' },
  'poe2-spirit-walker': { initials: 'SW', cls: 'Huntress' },
  'poe2-martial-artist': { initials: 'MA', cls: 'Monk' },
}

/** Glyph background per class, picked to sit with the BT portraits' palette. */
export const CLASS_COLORS: Record<string, string> = {
  Warrior: '#9b4a3a',
  Sorceress: '#3f6aa8',
  Ranger: '#4f7f3f',
  Huntress: '#2f7f74',
  Monk: '#a8833a',
  Mercenary: '#8a5a2e',
  Witch: '#6c4a92',
}

const ITEM_ICONS = new Set([...POE1_ITEM_ICONS, ...POE2_ITEM_ICONS])
const PNG_ICONS = new Set<string>([
  ...ITEM_ICONS,
  ...[...POE1_ASCENDANCIES, ...POE2_ASCENDANCIES].flatMap((g) => g.icons).filter((k) => !(k in GLYPH_ICONS)),
])

export const isItemIcon = (key: string) => ITEM_ICONS.has(key)
export const isKnownIcon = (key: string) => PNG_ICONS.has(key) || Object.hasOwn(GLYPH_ICONS, key)

export const iconsFor = (game: Game) =>
  game === 'poe2'
    ? { items: POE2_ITEM_ICONS, ascendancies: POE2_ASCENDANCIES }
    : { items: POE1_ITEM_ICONS, ascendancies: POE1_ASCENDANCIES }

/** Trade currency ids that have folder art under another name. */
const CURRENCY_ART: Record<Game, Record<string, string>> = {
  poe1: { alch: 'alchemy', chaos: 'chaos', divine: 'divine', exalted: 'exalt', mirror: 'mirror' },
  poe2: {
    alch: 'poe2-alchemy',
    annul: 'poe2-annul',
    aug: 'poe2-augment',
    chance: 'poe2-chance',
    chaos: 'poe2-chaos',
    divine: 'poe2-divine',
    exalted: 'poe2-exalt',
    gcp: 'poe2-gemcutter',
    mirror: 'poe2-mirror',
    regal: 'poe2-regal',
    transmute: 'poe2-transmute',
    vaal: 'poe2-vaal',
    wisdom: 'poe2-wisdom',
  },
}

/** Icon for a listing's price currency, or null when we ship no art for it (callers show the name). */
export function currencyIconUrl(game: Game, currency: string): string | null {
  const art = CURRENCY_ART[game]
  return Object.hasOwn(art, currency) ? folderIconUrl(art[currency]) : null
}

/** URL of a PNG icon, or null for glyph icons and keys we don't ship (never builds a URL from an unknown key). */
export function folderIconUrl(key: string | null): string | null {
  if (!key || !PNG_ICONS.has(key)) return null
  return assetUrl(`folder-icons/${key}.png`)
}
