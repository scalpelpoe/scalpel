import { closeSync, openSync, readSync, statSync } from 'node:fs'

/** What the game logs about online filters. `id` is the file name in the
 *  OnlineFilters folder; `hash` is the filter's own `#hash:` header value. */
export type FilterLogEvent =
  /** The game fetched the list of followed filters (no command needed). */
  | { kind: 'listed'; id: string; hash: string }
  | { kind: 'loaded'; id: string; hash: string }
  | { kind: 'failed'; id: string }

/** Anchored on the log prefix so chat text can't imitate a line. */
const PREFIX = /^\S+ \S+ \d+ \w+ \[\w+ Client \d+\] \[Item Filter\] /
const LISTED = /^List contained online filter (\S+) with hash: ([0-9a-f]{32})\b/
const FINISHED = /^Finished reloading online filter (\S+)\. Result: (\w+)\. Hash: ([0-9a-f]{32})?/
const FAILED = /^Failed to fetch online filter (\S+)\. Error:/

/** Large enough to reach the list the game fetched at startup in most sessions. */
const MAX_SCAN_BYTES = 8_000_000

const latestHashes = new Map<string, string>()
const listeners = new Set<(event: FilterLogEvent) => void>()

export function parseFilterLogLine(line: string): FilterLogEvent | null {
  const prefix = PREFIX.exec(line)
  if (!prefix) return null
  const body = line.slice(prefix[0].length)

  const listed = LISTED.exec(body)
  if (listed) return { kind: 'listed', id: listed[1], hash: listed[2] }

  const finished = FINISHED.exec(body)
  if (finished) {
    const [, id, result, hash] = finished
    return result === 'true' && hash ? { kind: 'loaded', id, hash } : { kind: 'failed', id }
  }

  const failed = FAILED.exec(body)
  // "online filter list" is the list fetch, not a filter.
  if (failed && failed[1] !== 'list') return { kind: 'failed', id: failed[1] }
  return null
}

function remember(event: FilterLogEvent): void {
  if (event.kind !== 'failed') latestHashes.set(event.id, event.hash)
}

function emit(event: FilterLogEvent): void {
  for (const cb of [...listeners]) cb(event)
}

export function ingestFilterLogLine(line: string): void {
  const event = parseFilterLogLine(line)
  if (!event) return
  remember(event)
  emit(event)
}

/** Learn hashes logged before Scalpel attached. Lines are read oldest first, so
 *  the newest mention of a filter wins. */
export function seedFilterHashes(path: string): void {
  let fd: number | null = null
  try {
    const size = statSync(path).size
    const length = Math.min(size, MAX_SCAN_BYTES)
    const buf = Buffer.alloc(length)
    fd = openSync(path, 'r')
    readSync(fd, buf, 0, length, size - length)
    for (const line of buf.toString('utf8').split(/\r?\n/)) {
      const event = parseFilterLogLine(line)
      if (event) remember(event)
    }
  } catch {
    /* no history: updates still show from the next list the game fetches */
  } finally {
    if (fd !== null) closeSync(fd)
  }
  // As list entries: an old load must not pass for the answer to a new sync.
  for (const [id, hash] of latestHashes) emit({ kind: 'listed', id, hash })
}

/** The newest hash the game reported for an online filter, if any. */
export function getLatestFilterHash(id: string): string | null {
  return latestHashes.get(id) ?? null
}

export function onFilterLogEvent(cb: (event: FilterLogEvent) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Vitest-only: clear module state between cases. */
export function _resetForTests(): void {
  latestHashes.clear()
  listeners.clear()
}
