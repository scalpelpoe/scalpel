import { promises as fs } from 'node:fs'
import {
  LIMITS,
  POECDN_PREFIX,
  SLOTS,
  type Slot,
  type SnapshotItem,
  SnapshotItemSchema,
  type StreamSnapshot,
} from '@scalpel/stream-contract'
import type { ProfileCharacter } from './sources/poe-ninja'
import { clip } from './text'

/** Gear the streamer captured from the game with the "Update Stream Slot" hotkey.
 *  poe.ninja's account list still names the character, but its gear sits behind
 *  bot protection, so the game's own item copy is the gear source: one hover and
 *  one key press per item, kept per character until the next capture replaces it. */

export interface CapturedItem {
  item: SnapshotItem
  atUtc: string
  /** The copied item's class ("Bows", "Quivers"), for the two-handed rule. */
  itemClass: string
}

export interface CapturedCharm extends CapturedItem {
  /** Cursor x at capture as a fraction of the game's height; null when the game window wasn't known. */
  x: number | null
}

export type FlaskKind = 'life' | 'mana'

export interface LocalGear {
  equipment: Partial<Record<Slot, CapturedItem>>
  flasks: Partial<Record<FlaskKind, CapturedItem>>
  charms: CapturedCharm[]
}

/** Where a captured item goes. */
export type CaptureTarget =
  | { kind: 'slot'; slot: Slot }
  | { kind: 'flask'; flask: FlaskKind }
  | { kind: 'charm'; x: number | null }

export const EMPTY_GEAR: LocalGear = { equipment: {}, flasks: {}, charms: [] }

/** A belt holds at most three charms. */
export const MAX_CHARMS = 3
/** Half an inventory cell (the panel is twelve cells wide): two captures closer than this hit the same charm slot. */
export const CHARM_SLOT_TOLERANCE = 0.024

export const TWO_HANDED = /^(Two Hand|Bows|Crossbows|Staves|Quarterstaves|Warstaves)/
const OFF_HAND_OF: Partial<Record<Slot, Slot>> = { Weapon: 'Offhand', Weapon2: 'Offhand2' }

function sameItem(a: SnapshotItem, b: SnapshotItem): boolean {
  const key = (i: SnapshotItem): string =>
    [i.name, i.baseType, ...i.sections.flatMap((s) => s.lines.map((l) => l.text))].join('|')
  return key(a) === key(b)
}

/** `gear` with `captured` placed at `target`. */
export function applyCapture(gear: LocalGear, target: CaptureTarget, captured: CapturedItem): LocalGear {
  if (target.kind === 'flask') return { ...gear, flasks: { ...gear.flasks, [target.flask]: captured } }

  if (target.kind === 'charm') {
    const { x } = target
    const sameSlot = (c: CapturedCharm): boolean =>
      x !== null && c.x !== null && Math.abs(c.x - x) < CHARM_SLOT_TOLERANCE
    // A capture replaces the charm in the slot it was hovered over, and a copy of itself anywhere.
    const kept = gear.charms.filter((c) => !sameSlot(c) && !sameItem(c.item, captured.item))
    const charms = [...kept, { ...captured, x }]
    // Over the belt's limit, the charm captured longest ago is the one that was swapped out.
    while (charms.length > MAX_CHARMS) {
      const oldest = charms.reduce((a, b) => (Date.parse(b.atUtc) < Date.parse(a.atUtc) ? b : a))
      charms.splice(charms.indexOf(oldest), 1)
    }
    return { ...gear, charms }
  }

  const equipment = { ...gear.equipment, [target.slot]: captured }
  // A two-handed weapon leaves no off hand, except a bow's quiver.
  const offHand = OFF_HAND_OF[target.slot]
  if (offHand && TWO_HANDED.test(captured.itemClass)) {
    const quiver = captured.itemClass === 'Bows' && equipment[offHand]?.itemClass === 'Quivers'
    if (!quiver) delete equipment[offHand]
  }
  return { ...gear, equipment }
}

export function gearCount(gear: LocalGear): number {
  return Object.keys(gear.equipment).length + Object.keys(gear.flasks).length + gear.charms.length
}

export interface LocalSnapshotOptions {
  now: Date
  hideCharacterName: boolean
  /** Captures newer than this are marked "just updated" for viewers. */
  recentMs: number
}

/** The snapshot for a character whose gear comes from captures: identity and skill
 *  names from poe.ninja's account list, items from the game. */
export function buildLocalSnapshot(who: ProfileCharacter, gear: LocalGear, opts: LocalSnapshotOptions): StreamSnapshot {
  const nowIso = opts.now.toISOString()
  const equipment: StreamSnapshot['equipment'] = {}
  for (const slot of SLOTS) {
    const captured = gear.equipment[slot]
    if (captured) equipment[slot] = captured.item
  }
  const recent = SLOTS.flatMap((slot) => {
    const captured = gear.equipment[slot]
    const fresh = captured && opts.now.getTime() - Date.parse(captured.atUtc) < opts.recentMs
    return fresh ? [{ slot, atUtc: captured.atUtc }] : []
  })
  // Unplaced charms (no cursor position) keep capture order after the placed ones.
  const charms = [...gear.charms].sort((a, b) => (a.x ?? Infinity) - (b.x ?? Infinity))

  return {
    schema: 1,
    game: 'poe2',
    character: {
      name: opts.hideCharacterName ? null : clip(who.name),
      class: clip(who.className ?? ''),
      level: Math.min(100, Math.max(1, Math.trunc(who.level ?? 1))),
      league: clip(who.league),
      activeWeaponSet: 1,
    },
    // Captures are the gear as the streamer showed it; there is no slower source to lag behind.
    source: { kind: 'scalpel', updatedUtc: nowIso },
    publishedUtc: nowIso,
    equipment,
    flasks: (['life', 'mana'] as const).flatMap((kind) => (gear.flasks[kind] ? [gear.flasks[kind].item] : [])),
    charms: charms.slice(0, LIMITS.charms).map((c) => c.item),
    jewels: [],
    other: [],
    skills: who.skills.slice(0, LIMITS.skills).map((s) => ({
      gem: {
        name: clip(s.name),
        icon: s.icon?.startsWith(POECDN_PREFIX) ? s.icon : null,
        level: null,
        quality: null,
      },
      supports: [],
    })),
    keystones: [],
    pob: null,
    patches: recent.slice(0, LIMITS.patches),
  }
}

export interface LocalGearStore {
  /** The character's captured gear; empty when nothing was captured. */
  load(key: string): Promise<LocalGear>
  save(key: string, gear: LocalGear): Promise<void>
  clear(key: string): Promise<void>
}

/** Characters kept on disk; the ones captured longest ago go first. */
const MAX_CHARACTERS = 12

interface GearFile {
  v: 1
  characters: Record<string, LocalGear>
}

function readCaptured(value: unknown): CapturedItem | null {
  const v = value as Partial<CapturedItem> | null
  if (!v || typeof v.atUtc !== 'string' || Number.isNaN(Date.parse(v.atUtc))) return null
  const item = SnapshotItemSchema.safeParse(v.item)
  if (!item.success) return null
  return { item: item.data, atUtc: v.atUtc, itemClass: typeof v.itemClass === 'string' ? v.itemClass : '' }
}

/** Read one character's gear from disk data, dropping anything that no longer fits the contract. */
function readGear(value: unknown): LocalGear {
  const v = (value ?? {}) as { equipment?: unknown; flasks?: unknown; charms?: unknown }
  const gear: LocalGear = { equipment: {}, flasks: {}, charms: [] }
  const equipment = (v.equipment ?? {}) as Record<string, unknown>
  for (const slot of SLOTS) {
    const captured = readCaptured(equipment[slot])
    if (captured) gear.equipment[slot] = captured
  }
  const flasks = (v.flasks ?? {}) as Record<string, unknown>
  for (const kind of ['life', 'mana'] as const) {
    const captured = readCaptured(flasks[kind])
    if (captured) gear.flasks[kind] = captured
  }
  for (const entry of Array.isArray(v.charms) ? v.charms : []) {
    const captured = readCaptured(entry)
    const x = (entry as { x?: unknown } | null)?.x
    if (captured) gear.charms.push({ ...captured, x: typeof x === 'number' && Number.isFinite(x) ? x : null })
  }
  gear.charms.splice(MAX_CHARMS)
  return gear
}

function lastCapture(gear: LocalGear): number {
  const all = [...Object.values(gear.equipment), ...Object.values(gear.flasks), ...gear.charms]
  return Math.max(0, ...all.map((c) => Date.parse(c.atUtc)))
}

/** Captured gear in one JSON file, read once and written on every change. */
export function createLocalGearStore(filePath: string): LocalGearStore {
  let cache: Record<string, LocalGear> | null = null

  async function all(): Promise<Record<string, LocalGear>> {
    if (cache) return cache
    const loaded: Record<string, LocalGear> = {}
    try {
      const file = JSON.parse(await fs.readFile(filePath, 'utf8')) as Partial<GearFile>
      if (file.v === 1 && file.characters && typeof file.characters === 'object') {
        for (const [key, value] of Object.entries(file.characters)) loaded[key] = readGear(value)
      }
    } catch {
      // No file yet, or one that can't be read: start empty.
    }
    cache = loaded
    return cache
  }

  async function write(characters: Record<string, LocalGear>): Promise<void> {
    const newest = Object.entries(characters)
      .sort(([, a], [, b]) => lastCapture(b) - lastCapture(a))
      .slice(0, MAX_CHARACTERS)
    cache = Object.fromEntries(newest)
    const file: GearFile = { v: 1, characters: cache }
    await fs.writeFile(filePath, JSON.stringify(file), 'utf8')
  }

  return {
    async load(key) {
      return (await all())[key] ?? EMPTY_GEAR
    },
    async save(key, gear) {
      await write({ ...(await all()), [key]: gear })
    },
    async clear(key) {
      const { [key]: _gone, ...rest } = await all()
      await write(rest)
    },
  }
}
