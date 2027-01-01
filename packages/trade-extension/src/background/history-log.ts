import { BLOCK_SIZE, blockKey, readHead, type StoredHead } from '../history/blocks'
import type { HistoryChange, HistoryEntry } from '../history/types'
import { sameSearch } from '../site/location'
import type { RemovableStore } from '../storage/kv'
import { backupKey, isFutureVersion, KEYS, normalizeHistory } from '../storage/schema'

export interface HistoryLog {
  /** Rejects when the browser doesn't save it. */
  apply(change: HistoryChange): Promise<void>
}

/** Every change to the search history, from every tab. Make only one: it takes turns with itself. */
export function createHistoryLog(kv: RemovableStore): HistoryLog {
  const writeHead = (blocks: number, data: HistoryEntry[]) =>
    kv.set(KEYS.history, { rev: 0, writer: 'background', blocks, data } satisfies StoredHead)

  /** The head, safe to overwrite. */
  const openHead = async () => {
    const head = await readHead(kv)
    const backup = backupKey(KEYS.history)
    if (head.dirty && (await kv.get(backup)) === undefined) await kv.set(backup, head.raw)
    return head
  }

  const log = async (raw: HistoryEntry): Promise<void> => {
    const [entry] = normalizeHistory([raw]).value
    if (!entry) return
    const { entries, blocks } = await openHead()
    if (entries.length > 0 && sameSearch(entries[0].location, entry.location)) return
    if (entries.length < BLOCK_SIZE) return writeHead(blocks, [entry, ...entries])
    // The block first. If the browser stops in between, `history` still has these searches, and the next one redoes this.
    await kv.set(blockKey(blocks), entries)
    await writeHead(blocks + 1, [entry])
  }

  const remove = async (ids: string[]): Promise<void> => {
    const gone = new Set(ids)
    const without = <T>(list: T[]): T[] =>
      list.filter((e) => {
        const id = (e as { id?: unknown } | null)?.id
        return typeof id !== 'string' || !gone.has(id)
      })
    const { entries, blocks } = await openHead()
    const kept = without(entries)
    let left = gone.size - (entries.length - kept.length)
    if (kept.length < entries.length) {
      // A block whose count was never saved has the same searches.
      await kv.remove([blockKey(blocks)])
      await writeHead(blocks, kept)
    }
    for (let n = blocks - 1; n >= 0 && left > 0; n--) {
      const block = await kv.get<unknown>(blockKey(n))
      if (!Array.isArray(block)) continue
      const rest = without(block)
      left -= block.length - rest.length
      if (rest.length < block.length) await kv.set(blockKey(n), rest)
    }
  }

  const clear = async (): Promise<void> => {
    const { blocks } = await readHead(kv)
    // One more than there are: a block whose count was never saved.
    const keys = Array.from({ length: blocks + 1 }, (_, n) => blockKey(n))
    await kv.remove([backupKey(KEYS.history), ...keys])
    await writeHead(0, [])
  }

  let queue: Promise<unknown> = Promise.resolve()
  return {
    apply(change) {
      const run = queue.then(async () => {
        if (isFutureVersion(await kv.get(KEYS.version))) return
        if (change.type === 'historyLog') await log(change.entry)
        else if (change.type === 'historyRemove') await remove(change.ids)
        else await clear()
      })
      queue = run.catch(() => {})
      return run
    },
  }
}
