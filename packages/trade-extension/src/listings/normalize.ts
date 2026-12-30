import { grantedSkillSockets } from '@shared/granted-skill-sockets'
import type { Listing, ListingMod } from './types'

type Kind = ListingMod['kind']

interface RawMod {
  description?: unknown
  domain?: unknown
  hash?: unknown
  mods?: Array<{ name?: unknown; tier?: unknown; magnitudes?: unknown }>
}

/** Minimal structural view of one trade `fetch` result entry. */
export interface RawListing {
  id: string
  listing: {
    price?: { amount: number; currency: string } | null
    account: { name: string; lastCharacterName?: string | null }
    indexed?: unknown
    fee?: unknown
  }
  item: {
    name?: string
    typeLine?: string
    baseType?: string
    ilvl?: number | null
    sockets?: unknown[]
    grantedSkills?: unknown
    socketedItems?: unknown
    /** `text` is the item's in-game copy text, base64. PoE1 only. */
    extended?: { hashes?: Record<string, Array<[string, number[]]>>; text?: unknown }
    [key: string]: unknown
  }
}

const KIND_VALUES: readonly string[] = [
  'implicit',
  'explicit',
  'crafted',
  'fractured',
  'enchant',
  'rune',
  'desecrated',
  'pseudo',
]

const KINDS: Array<[string, Kind]> = [
  ['implicitMods', 'implicit'],
  ['explicitMods', 'explicit'],
  ['craftedMods', 'crafted'],
  ['fracturedMods', 'fractured'],
  ['enchantMods', 'enchant'],
  ['runeMods', 'rune'],
  ['desecratedMods', 'desecrated'],
  ['pseudoMods', 'pseudo'],
]

/** `[A|B]` -> `B`, `[A]` -> `A`; `<<...>>` tokens removed. */
export function cleanText(s: string): string {
  return s
    .replace(/<<[^>]*>>/g, '')
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
    .replace(/\[([^\]]*)\]/g, '$1')
    .trim()
}

/** `[{min:"38",max:"42"}]` -> numeric ranges; the whole list is dropped when any entry is not a finite pair. */
function magnitudesOf(v: unknown): { magnitudes?: Array<{ min: number; max: number }> } {
  if (!Array.isArray(v) || v.length === 0) return {}
  const out: Array<{ min: number; max: number }> = []
  for (const e of v) {
    if (typeof e !== 'object' || e === null) return {}
    const min = Number((e as { min?: unknown }).min)
    const max = Number((e as { max?: unknown }).max)
    if (!Number.isFinite(min) || !Number.isFinite(max)) return {}
    out.push({ min, max })
  }
  return { magnitudes: out }
}

/** For a line made of more than one mod. */
function allMagnitudesOf(mods: unknown): { allMagnitudes?: Array<Array<{ min: number; max: number }>> } {
  if (!Array.isArray(mods) || mods.length < 2) return {}
  const all = mods.map((mod) => magnitudesOf(mod?.magnitudes).magnitudes)
  return { allMagnitudes: all.every((ranges) => ranges !== undefined) ? all : [] }
}

function normalizeMods(item: RawListing['item']): ListingMod[] {
  const out: ListingMod[] = []
  const hashes = item.extended?.hashes ?? {}
  for (const [field, arrayKind] of KINDS) {
    const arr = item[field]
    if (!Array.isArray(arr)) continue
    arr.forEach((entry: unknown, index: number) => {
      if (typeof entry === 'string') {
        const kind = arrayKind
        out.push({ text: cleanText(entry), kind, statIds: [], affixName: null, tier: null })
        return
      }
      if (typeof entry !== 'object' || entry === null) return
      const e = entry as RawMod
      if (typeof e.description !== 'string') return
      const kind: Kind = typeof e.domain === 'string' && KIND_VALUES.includes(e.domain) ? (e.domain as Kind) : arrayKind
      let statIds: string[] = []
      if (typeof e.hash === 'string') statIds = [e.hash.replace(/^stat\./, '')]
      else
        statIds = (hashes[kind] ?? []).filter(([, idx]) => Array.isArray(idx) && idx.includes(index)).map(([id]) => id)
      const m = Array.isArray(e.mods) ? e.mods[0] : undefined
      out.push({
        text: cleanText(e.description),
        kind,
        statIds,
        affixName: typeof m?.name === 'string' ? m.name : null,
        tier: typeof m?.tier === 'string' ? m.tier : null,
        ...magnitudesOf(m?.magnitudes),
        ...allMagnitudesOf(e.mods),
      })
    })
  }
  return out
}

/**
 * The item's art folder under `2DItems/` (e.g. `Armours/BodyArmours`), read from the icon URL's
 * base64 JSON segment; any other shape gives null.
 */
export function categoryFromIcon(icon: unknown): string | null {
  if (typeof icon !== 'string') return null
  const seg = /\/gen\/image\/([A-Za-z0-9_-]+)\//.exec(icon)?.[1]
  if (!seg) return null
  try {
    const parsed = JSON.parse(atob(seg.replace(/-/g, '+').replace(/_/g, '/')))
    const f = Array.isArray(parsed) ? parsed[2]?.f : null
    if (typeof f !== 'string' || !f.startsWith('2DItems/')) return null
    const parts = f.slice('2DItems/'.length).split('/')
    return parts.length >= 2 ? parts.slice(0, -1).join('/') : null
  } catch {
    return null
  }
}

const ART_ORIGIN = 'https://web.poecdn.com/'

export function normalizeListing(raw: RawListing): Listing {
  const { listing, item } = raw
  const p = listing.price
  const price =
    p && typeof p.amount === 'number' && Number.isFinite(p.amount) && typeof p.currency === 'string' && p.currency
      ? { amount: p.amount, currency: p.currency }
      : null
  const acct = listing.account
  const skillSockets = grantedSkillSockets(item)
  return {
    id: raw.id,
    seller: {
      account: typeof acct?.name === 'string' ? acct.name : '',
      character: typeof acct?.lastCharacterName === 'string' ? acct.lastCharacterName : null,
    },
    price,
    icon: typeof item.icon === 'string' && item.icon.startsWith(ART_ORIGIN) ? item.icon : null,
    indexed: typeof listing.indexed === 'string' ? listing.indexed : null,
    instant: !!listing.fee,
    item: {
      name: typeof item.name === 'string' ? cleanText(item.name) : '',
      typeLine: typeof item.typeLine === 'string' ? cleanText(item.typeLine) : '',
      baseType: typeof item.baseType === 'string' ? cleanText(item.baseType) : '',
      ilvl: typeof item.ilvl === 'number' && Number.isFinite(item.ilvl) ? item.ilvl : null,
      socketCount: Array.isArray(item.sockets) ? item.sockets.length : 0,
      category: categoryFromIcon(item.icon),
      ...(typeof item.rarity === 'string' ? { rarity: item.rarity } : {}),
      ...(item.corrupted === true ? { corrupted: true as const } : {}),
      ...(skillSockets.length > 0 ? { skillSockets } : {}),
      mods: normalizeMods(item),
    },
  }
}
