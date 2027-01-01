import type { KeyValueStore } from '../storage/kv'
import { KEYS, normalizeHistory } from '../storage/schema'
import type { HistoryEntry } from './types'

/**
 * The history has no end, so it is not one value: every save would write all of it, and every open trade tab would
 * hear it. `history` holds the newest searches and how many full blocks there are. A full one moves to `history:<n>`,
 * counted from 0, and only removing a search changes it after that.
 */
export const BLOCK_SIZE = 200

export const blockKey = (n: number): string => `${KEYS.history}:${n}`

/** What `history` holds. `rev` and `writer` are there for 0.2.0 and older, which can't read it without them. */
export interface StoredHead {
  rev: number
  writer: string
  blocks: number
  data: HistoryEntry[]
}

export interface HistoryHead {
  /** Newest first. */
  entries: HistoryEntry[]
  blocks: number
  /** Something in it was unreadable: back up `raw` before you write. */
  dirty: boolean
  raw: unknown
}

/** An older version writes `history` without the count. Its blocks are still there. */
async function countBlocks(kv: KeyValueStore): Promise<number> {
  let n = 0
  while ((await kv.get<unknown>(blockKey(n))) !== undefined) n++
  return n
}

export async function readHead(kv: KeyValueStore): Promise<HistoryHead> {
  const raw = await kv.get<unknown>(KEYS.history)
  const stored = (typeof raw === 'object' && raw !== null && 'data' in raw ? raw : { data: raw }) as Partial<StoredHead>
  const { value, dirty } = normalizeHistory(stored.data)
  const counted = Number.isInteger(stored.blocks) && (stored.blocks as number) >= 0
  return { entries: value, blocks: counted ? (stored.blocks as number) : await countBlocks(kv), dirty, raw }
}

export async function readBlock(kv: KeyValueStore, n: number): Promise<HistoryEntry[]> {
  return normalizeHistory(await kv.get<unknown>(blockKey(n))).value
}
