import { ninjaItemText, type GearProperty } from './ninja-item-text'
import { modEntryCategory, modEntryText, type FetchItemMod, type ModCategory } from './trade-mod-entry'

/** The part of a trade `/fetch` item this reads. */
export interface CopyTextItem {
  name?: string
  typeLine?: string
  baseType?: string
  frameType?: number
  ilvl?: number
  identified?: boolean
  corrupted?: boolean
  doubleCorrupted?: boolean
  sanctified?: boolean
  properties?: GearProperty[]
  requirements?: GearProperty[]
  sockets?: Array<{ type?: string }>
  implicitMods?: FetchItemMod[]
  explicitMods?: FetchItemMod[]
  mutatedMods?: FetchItemMod[]
  fracturedMods?: FetchItemMod[]
  craftedMods?: FetchItemMod[]
  desecratedMods?: FetchItemMod[]
  enchantMods?: FetchItemMod[]
  runeMods?: FetchItemMod[]
  extended?: {
    /** PoE1 only: base64 of GGG's own Ctrl+C text for the item. */
    text?: string
  }
}

// The item is unvalidated JSON, so every field is checked before use.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)

const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)

const isValue = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.length === 2 &&
  (typeof v[0] === 'string' || typeof v[0] === 'number') &&
  typeof v[1] === 'number'

const properties = (v: unknown): GearProperty[] =>
  list(v)
    .filter(
      (p): p is Record<string, unknown> =>
        isObject(p) && typeof p.name === 'string' && Array.isArray(p.values) && p.values.every(isValue),
    )
    .map((p) => ({
      name: p.name as string,
      values: p.values as GearProperty['values'],
      displayMode: num(p.displayMode),
    }))

const sockets = (v: unknown): Array<{ type?: string }> =>
  list(v)
    .filter(isObject)
    .map((s) => ({ type: typeof s.type === 'string' ? s.type : undefined }))

const mods = (v: unknown): FetchItemMod[] =>
  list(v).filter((e): e is FetchItemMod => typeof e === 'string' || (isObject(e) && typeof e.description === 'string'))

const texts = (v: unknown): string[] => mods(v).map(modEntryText)

/** Undefined for invalid base64. */
function decodeBase64(b64: string): string | undefined {
  try {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  } catch {
    return undefined
  }
}

/** The in-game Ctrl+C text for a trade listing, so "Copy to Clipboard" on a result
 *  pastes into anything that reads GGG's format (plugins, PoB, Scalpel itself, #697).
 *  Used by the app and by the Scalpel Trade browser extension.
 *
 *  PoE1 /fetch carries GGG's own copy text as base64 in `extended.text`; use it
 *  verbatim. PoE2 /trade2 does not send it, so rebuild it from the item JSON with
 *  the Stream renderer, which already turns this same GGG item shape into
 *  basic-copy text. Undefined when neither works (the caller falls back to its
 *  own minimal text). */
export function listingCopyText(item: CopyTextItem): string | undefined {
  const b64 = item.extended?.text
  if (b64 && typeof b64 === 'string') {
    const text = decodeBase64(b64)
    if (text !== undefined) return text.replace(/\s+$/, '')
  }

  const typeLine: unknown = item.typeLine ?? item.baseType
  const baseType: unknown = item.baseType
  if (!typeLine || typeof typeLine !== 'string') return undefined
  if (baseType !== undefined && typeof baseType !== 'string') return undefined

  // GGG folds fractured/crafted/desecrated into explicitMods, tagged per entry.
  const folded = mods(item.explicitMods)
  const inCategory = (cat: ModCategory | null): string[] =>
    folded.filter((e) => modEntryCategory(e) === cat).map(modEntryText)

  const text = ninjaItemText({
    name: typeof item.name === 'string' ? item.name : '',
    typeLine,
    baseType,
    frameType: num(item.frameType),
    ilvl: num(item.ilvl),
    identified: bool(item.identified),
    corrupted: bool(item.corrupted),
    doubleCorrupted: bool(item.doubleCorrupted),
    sanctified: bool(item.sanctified),
    properties: properties(item.properties),
    requirements: properties(item.requirements),
    sockets: sockets(item.sockets),
    implicitMods: texts(item.implicitMods),
    enchantMods: texts(item.enchantMods),
    runeMods: texts(item.runeMods),
    explicitMods: [...inCategory(null), ...inCategory('mutated'), ...texts(item.mutatedMods)],
    fracturedMods: [...texts(item.fracturedMods), ...inCategory('fractured')],
    craftedMods: [...texts(item.craftedMods), ...inCategory('crafted')],
    desecratedMods: [...texts(item.desecratedMods), ...inCategory('desecrated')],
  })
  return text ?? undefined
}
