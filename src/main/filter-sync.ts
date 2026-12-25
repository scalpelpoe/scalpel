import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import type Store from 'electron-store'
import type { AppSettings } from '@shared/types'
import type { FilterSyncPhase, FilterSyncStatus } from '@shared/filter-sync'
import { getBaselineByLocalPath } from './baselines'
import { isWatchingClientLog } from './client-log'
import { getLatestFilterHash, onFilterLogEvent } from './client-log/filter-log'
import { setSyncLock } from './filter/sync-lock'
import { getPoeVersion } from './game-state'
import { onlineFiltersDir } from './mac-game-dirs'
import { switchFilterInGame } from './overlay'
import { getProfileBackedSetting } from './profiles/profile-settings'

/** Downloads normally take under a second; the slowest one seen took 20. */
const LOG_TIMEOUT_MS = 25_000
/** Without Client.txt nothing reports "unchanged", so settle on the cached file. */
const FILE_TIMEOUT_MS = 5_000
const FILE_POLL_MS = 500
/** Enough for the metadata block at the top of a filter. */
const HEADER_BYTES = 4096

export interface OnlineFilterRef {
  /** Display name, which is what `/itemfilter` takes. */
  name: string
  /** File name in the OnlineFilters folder, and the id the game logs. */
  id: string
  onlineDir: string
  localPath: string
  localFileName: string
}

interface PendingSync {
  ref: OnlineFilterRef
  phase: FilterSyncPhase
  /** The downloaded filter, held because the game clears its cached copies. */
  content: string | null
  switchingBack: boolean
}

let pending: PendingSync | null = null
let notify: () => void = () => {}

export function setFilterSyncListener(cb: () => void): void {
  notify = cb
}

export function safeFilterName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, '_')
}

function headerValue(content: string, key: 'name' | 'hash'): string | null {
  for (const line of content.split('\n', 15)) {
    if (line.startsWith(`#${key}:`)) return line.slice(key.length + 2).trim() || null
  }
  return null
}

function readHeader(path: string): string {
  let fd: number | null = null
  try {
    fd = openSync(path, 'r')
    const buf = Buffer.alloc(HEADER_BYTES)
    return buf.toString('utf8', 0, readSync(fd, buf, 0, HEADER_BYTES, 0))
  } catch {
    return ''
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

function readContent(path: string): string | null {
  try {
    return readFileSync(path, 'utf-8')
  } catch {
    return null
  }
}

function findCached(onlineDir: string, safeName: string): { id: string; name: string } | null {
  try {
    for (const id of readdirSync(onlineDir)) {
      const name = headerValue(readHeader(join(onlineDir, id)), 'name')
      if (name && safeFilterName(name) === safeName) return { id, name }
    }
  } catch {
    /* folder missing */
  }
  return null
}

/** The online filter behind the active local copy. The game clears its cached
 *  copies, so fall back to what was recorded at import. */
export function resolveOnlineFilter(store: Store<AppSettings>): OnlineFilterRef | { error: string } {
  const filterDir = getProfileBackedSetting(store, 'filterDir') as string
  const localPath = getProfileBackedSetting(store, 'filterPath') as string
  if (!filterDir || !localPath) return { error: 'No filter configured' }

  const localFileName = basename(localPath, '.filter')
  if (!localFileName.endsWith('-local')) return { error: 'Active filter is not an imported online filter' }

  const baseline = getBaselineByLocalPath(localPath)?.meta
  let onlineDir: string | null = null
  try {
    onlineDir = onlineFiltersDir(filterDir)
  } catch {
    /* filter folder missing */
  }
  onlineDir ??= join(filterDir, 'OnlineFilters')

  const cached = findCached(onlineDir, localFileName.slice(0, -'-local'.length))
  const name = cached?.name ?? baseline?.filterName
  const id = cached?.id ?? (baseline && basename(baseline.onlinePath))
  if (!name || !id) return { error: 'Could not find matching online filter' }
  return { name, id, onlineDir, localPath, localFileName }
}

/** The pending sync, dropped once the user has moved to another filter. */
function activeSync(store: Store<AppSettings>): PendingSync | null {
  if (pending && pending.ref.localPath !== getProfileBackedSetting(store, 'filterPath')) setPending(null)
  return pending
}

function setPending(sync: PendingSync | null): void {
  pending = sync
  setSyncLock(sync?.ref.localPath ?? null)
}

export function getFilterSyncStatus(store: Store<AppSettings>): FilterSyncStatus {
  const phase = activeSync(store)?.phase ?? 'idle'
  const ref = resolveOnlineFilter(store)
  if ('error' in ref) return { hasOnlineSource: false, updateAvailable: false, phase }

  // The local copy keeps the `#hash:` header of the version it is based on.
  const localHash = headerValue(readHeader(ref.localPath), 'hash')
  const onlineHash = getLatestFilterHash(ref.id) ?? headerValue(readHeader(join(ref.onlineDir, ref.id)), 'hash')
  return {
    hasOnlineSource: true,
    updateAvailable: !!localHash && !!onlineHash && localHash !== onlineHash,
    phase,
  }
}

/** Resolve with the online filter's content once the game has loaded it, or null
 *  when it couldn't. Call before sending the command so no log line is missed. */
function waitForDownload(
  ref: OnlineFilterRef,
  localHash: string | null,
): { done: Promise<string | null>; cancel: () => void } {
  const cachedPath = join(ref.onlineDir, ref.id)
  const startedAt = Date.now()
  let cleanup = (): void => {}
  const done = new Promise<string | null>((resolve) => {
    const useLog = isWatchingClientLog(getPoeVersion())
    const settle = (content: string | null): void => {
      cleanup()
      resolve(content)
    }

    const unsubscribe = onFilterLogEvent((event) => {
      if (event.kind === 'listed') return
      if (event.kind === 'failed') {
        if (event.id === ref.id) settle(null)
        return
      }
      const content = readContent(join(ref.onlineDir, event.id))
      // By name, not id: a filter deleted and made again online gets a new id.
      if (content !== null && headerValue(content, 'name') === ref.name) settle(content)
      else if (event.id === ref.id) settle(null)
    })

    const poll = useLog
      ? null
      : setInterval(() => {
          try {
            if (statSync(cachedPath).mtimeMs < startedAt) return
          } catch {
            return
          }
          const content = readContent(cachedPath)
          if (content !== null && headerValue(content, 'hash') !== localHash) settle(content)
        }, FILE_POLL_MS)

    const timeout = setTimeout(
      () => {
        const content = readContent(cachedPath)
        const isNewer = content !== null && headerValue(content, 'hash') !== localHash
        // With a log, silence means the download never finished; a cached copy
        // that matches ours proves nothing about what is online.
        settle(useLog && !isNewer ? null : content)
      },
      useLog ? LOG_TIMEOUT_MS : FILE_TIMEOUT_MS,
    )

    cleanup = () => {
      unsubscribe()
      if (poll) clearInterval(poll)
      clearTimeout(timeout)
    }
  })
  return { done, cancel: () => cleanup() }
}

/** Select the online filter in game, which makes the game fetch its newest
 *  version. Sends one command; the result arrives through the status listener. */
export async function startFilterSync(store: Store<AppSettings>): Promise<{ ok: boolean; error?: string }> {
  if (activeSync(store)) return { ok: false, error: 'A filter sync is already in progress' }
  const ref = resolveOnlineFilter(store)
  if ('error' in ref) return { ok: false, error: ref.error }

  const localHash = headerValue(readHeader(ref.localPath), 'hash')
  const sync: PendingSync = { ref, phase: 'syncing', content: null, switchingBack: false }
  setPending(sync)
  notify()
  const download = waitForDownload(ref, localHash)
  try {
    await switchFilterInGame(ref.name)
  } catch (err) {
    download.cancel()
    if (pending === sync) setPending(null)
    notify()
    return { ok: false, error: String(err) }
  }

  void download.done.then((content) => {
    if (pending !== sync) return
    sync.content = content
    if (content === null) sync.phase = 'failed'
    else sync.phase = localHash && headerValue(content, 'hash') === localHash ? 'current' : 'ready'
    notify()
  })
  return { ok: true }
}

/** Merge the downloaded version if there is one, then select the local copy in
 *  game again. Sends one command, and can be retried if that command fails. */
export async function finishFilterSync<T>(
  store: Store<AppSettings>,
  merge: (ref: OnlineFilterRef, content: string) => T,
): Promise<{ ok: true; merged?: T } | { ok: false; error: string }> {
  const sync = activeSync(store)
  if (!sync || sync.phase === 'syncing' || sync.switchingBack) return { ok: false, error: 'No filter sync to finish' }
  sync.switchingBack = true
  try {
    let merged: T | undefined
    if (sync.phase === 'ready' && sync.content !== null) {
      merged = merge(sync.ref, sync.content)
      sync.phase = 'applied'
    }
    await switchFilterInGame(sync.ref.localFileName)
    if (pending === sync) setPending(null)
    return { ok: true, merged }
  } catch (err) {
    return { ok: false, error: String(err) }
  } finally {
    sync.switchingBack = false
    notify()
  }
}

/** Another filter switch was sent, so the online filter is no longer active. */
export function cancelFilterSync(): void {
  if (!pending) return
  setPending(null)
  notify()
}
