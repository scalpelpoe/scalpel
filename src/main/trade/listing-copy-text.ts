import { ninjaItemText } from '../stream/ninja-item-text'
import { NinjaItemDataSchema } from '../stream/sources/ninja-types'
import { modEntryCategory, modEntryText, type FetchEntry, type FetchItemMod, type ModCategory } from './trade'

type FetchItem = NonNullable<FetchEntry['item']>

/** The in-game Ctrl+C text for a trade listing, so "Copy to Clipboard" on a result
 *  pastes into anything that reads GGG's format (plugins, PoB, Scalpel itself, #697).
 *
 *  PoE1 /fetch carries GGG's own copy text as base64 in `extended.text`; use it
 *  verbatim. PoE2 /trade2 does not send it, so rebuild it from the item JSON with
 *  the Stream renderer, which already turns this same GGG item shape into
 *  basic-copy text. Undefined when neither works (the renderer falls back to its
 *  own minimal text). */
export function listingCopyText(item: FetchItem): string | undefined {
  const b64 = item.extended?.text
  if (b64) return Buffer.from(b64, 'base64').toString('utf8').replace(/\s+$/, '')

  const typeLine = item.typeLine ?? item.baseType
  if (!typeLine) return undefined

  const texts = (arr: FetchItemMod[] | undefined): string[] => (arr ?? []).map(modEntryText)
  // GGG folds fractured/crafted/desecrated into explicitMods, tagged per entry.
  const folded = item.explicitMods ?? []
  const inCategory = (cat: ModCategory | null): string[] =>
    folded.filter((e) => modEntryCategory(e) === cat).map(modEntryText)

  const parsed = NinjaItemDataSchema.safeParse({
    name: item.name ?? '',
    typeLine,
    baseType: item.baseType,
    frameType: item.frameType,
    ilvl: item.ilvl,
    identified: item.identified,
    corrupted: item.corrupted,
    doubleCorrupted: item.doubleCorrupted,
    sanctified: item.sanctified,
    properties: item.properties ?? [],
    requirements: item.requirements ?? [],
    sockets: item.sockets ?? [],
    implicitMods: texts(item.implicitMods),
    enchantMods: texts(item.enchantMods),
    runeMods: texts(item.runeMods),
    explicitMods: [...inCategory(null), ...inCategory('mutated'), ...texts(item.mutatedMods)],
    fracturedMods: [...texts(item.fracturedMods), ...inCategory('fractured')],
    craftedMods: [...texts(item.craftedMods), ...inCategory('crafted')],
    desecratedMods: [...texts(item.desecratedMods), ...inCategory('desecrated')],
  })
  if (!parsed.success) return undefined
  return ninjaItemText(parsed.data) ?? undefined
}
