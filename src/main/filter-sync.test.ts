import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const OLD = 'a'.repeat(32)
const NEW = 'b'.repeat(32)

const mocks = vi.hoisted(() => ({
  settings: { filterDir: '', filterPath: '' } as Record<string, string>,
  baseline: null as { filterName: string; onlinePath: string } | null,
  watching: true,
  send: vi.fn(async (_name: string, _current?: string) => {}),
  handle: vi.fn(),
}))

vi.mock('electron', () => ({ ipcMain: { handle: mocks.handle } }))
vi.mock('./overlay', () => ({ switchFilterInGame: mocks.send }))
vi.mock('./baselines', () => ({
  getBaselineByLocalPath: () => (mocks.baseline ? { content: '', meta: mocks.baseline } : null),
}))
vi.mock('./client-log', () => ({ isWatchingClientLog: () => mocks.watching }))
vi.mock('./game-state', () => ({ getPoeVersion: () => 2 }))
vi.mock('./filter-state', () => ({ getCurrentFilter: () => ({ path: mocks.settings.filterPath }) }))
vi.mock('./profiles/profile-settings', () => ({
  getProfileBackedSetting: (_store: unknown, key: string) => mocks.settings[key],
}))

import { _resetForTests, ingestFilterLogLine } from './client-log/filter-log'
import { handleFilterEdit, syncLockError } from './filter/sync-lock'
import { cancelFilterSync, finishFilterSync, getFilterSyncStatus, startFilterSync } from './filter-sync'

const store = {} as Parameters<typeof startFilterSync>[0]
const filter = (name: string, hash: string): string => `#Online Item Filter\n#name:${name}\n#hash:${hash}\nShow\n`
const log = (body: string): void =>
  ingestFilterLogLine(`2026/12/25 07:21:32 12 ab [INFO Client 1] [Item Filter] ${body}`)
const logLoaded = (id: string, hash: string): void =>
  log(`Finished reloading online filter ${id}. Result: true. Hash: ${hash}. Type: Normal. Message: `)
const phase = (): string => getFilterSyncStatus(store).phase

let dir: string
const cache = (id: string, name: string, hash: string): void =>
  writeFileSync(join(dir, 'OnlineFilters', id), filter(name, hash))

beforeEach(() => {
  vi.useFakeTimers()
  _resetForTests()
  dir = mkdtempSync(join(tmpdir(), 'scalpel-sync-'))
  mkdirSync(join(dir, 'OnlineFilters'))
  mocks.settings = { filterDir: dir, filterPath: join(dir, 'Loot-local.filter') }
  writeFileSync(mocks.settings.filterPath, filter('Loot-local', OLD))
  mocks.baseline = { filterName: 'Loot', onlinePath: join(dir, 'OnlineFilters', 'id1') }
  mocks.watching = true
  mocks.send.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  cancelFilterSync()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

describe('update detection', () => {
  it('flags an update from the logged list, without any command or cached file', () => {
    expect(getFilterSyncStatus(store)).toEqual({ hasOnlineSource: true, updateAvailable: false, phase: 'idle' })
    log(`List contained online filter id1 with hash: ${NEW} (local hash is: ${NEW})`)
    expect(getFilterSyncStatus(store).updateAvailable).toBe(true)
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('clears once the local copy is based on that version', () => {
    log(`List contained online filter id1 with hash: ${NEW} (local hash is: ${NEW})`)
    writeFileSync(mocks.settings.filterPath, filter('Loot-local', NEW))
    expect(getFilterSyncStatus(store).updateAvailable).toBe(false)
  })

  it('falls back to the cached file when the log has nothing', () => {
    cache('id1', 'Loot', NEW)
    expect(getFilterSyncStatus(store).updateAvailable).toBe(true)
  })

  it('reports no source when neither the cache nor an import record knows the filter', () => {
    mocks.baseline = null
    expect(getFilterSyncStatus(store).hasOnlineSource).toBe(false)
  })
})

describe('sync', () => {
  it('sends one command per step and hands the download to the merge', async () => {
    expect(await startFilterSync(store)).toEqual({ ok: true })
    expect(mocks.send.mock.calls).toEqual([['Loot']])
    expect(phase()).toBe('syncing')

    cache('id1', 'Loot', NEW)
    logLoaded('id1', NEW)
    await vi.advanceTimersByTimeAsync(0)
    expect(phase()).toBe('ready')

    // The game may clear its cache before the user applies.
    rmSync(join(dir, 'OnlineFilters', 'id1'))
    const merge = vi.fn((_ref: unknown, _content: string) => 'merged')
    expect(await finishFilterSync(store, merge)).toEqual({ ok: true, merged: 'merged' })
    expect(merge.mock.calls[0][1]).toBe(filter('Loot', NEW))
    expect(mocks.send.mock.calls).toEqual([['Loot'], ['Loot-local']])
    expect(phase()).toBe('idle')
  })

  it('only switches back when the download matches the local copy', async () => {
    await startFilterSync(store)
    cache('id1', 'Loot', OLD)
    logLoaded('id1', OLD)
    await vi.advanceTimersByTimeAsync(0)
    expect(phase()).toBe('current')
    const merge = vi.fn()
    await finishFilterSync(store, merge)
    expect(merge).not.toHaveBeenCalled()
    expect(mocks.send).toHaveBeenLastCalledWith('Loot-local')
  })

  it('ignores other filters and accepts a new id with the same name', async () => {
    await startFilterSync(store)
    cache('other', 'Different', NEW)
    logLoaded('other', NEW)
    await vi.advanceTimersByTimeAsync(0)
    expect(phase()).toBe('syncing')
    cache('id2', 'Loot', NEW)
    logLoaded('id2', NEW)
    await vi.advanceTimersByTimeAsync(0)
    expect(phase()).toBe('ready')
  })

  it('fails when the game reports an error or never answers', async () => {
    await startFilterSync(store)
    log('Failed to fetch online filter id1. Error: nope')
    await vi.advanceTimersByTimeAsync(0)
    expect(phase()).toBe('failed')
    cancelFilterSync()

    await startFilterSync(store)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(phase()).toBe('failed')
  })

  it('returns to idle when the command could not be sent', async () => {
    mocks.send.mockRejectedValueOnce(new Error('no focus'))
    expect((await startFilterSync(store)).ok).toBe(false)
    expect(phase()).toBe('idle')
    expect(syncLockError()).toBeNull()
  })

  it('does not merge twice when the switch back has to be retried', async () => {
    await startFilterSync(store)
    cache('id1', 'Loot', NEW)
    logLoaded('id1', NEW)
    await vi.advanceTimersByTimeAsync(0)
    const merge = vi.fn(() => 'merged')
    mocks.send.mockRejectedValueOnce(new Error('no focus'))
    expect((await finishFilterSync(store, merge)).ok).toBe(false)
    expect(phase()).toBe('applied')
    expect((await finishFilterSync(store, merge)).ok).toBe(true)
    expect(merge).toHaveBeenCalledTimes(1)
  })

  it('stays ready when the merge throws', async () => {
    await startFilterSync(store)
    cache('id1', 'Loot', NEW)
    logLoaded('id1', NEW)
    await vi.advanceTimersByTimeAsync(0)
    const result = await finishFilterSync(store, () => {
      throw new Error('disk full')
    })
    expect(result.ok).toBe(false)
    expect(phase()).toBe('ready')
    expect(mocks.send).toHaveBeenCalledTimes(1)
  })

  it('watches the cached file when there is no Client.txt', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ now: Date.now() - 5_000 })
    mocks.watching = false
    await startFilterSync(store)
    cache('id1', 'Loot', NEW)
    await vi.advanceTimersByTimeAsync(600)
    expect(phase()).toBe('ready')
  })

  it('settles as current without Client.txt when the cached file did not change', async () => {
    mocks.watching = false
    cache('id1', 'Loot', OLD)
    await startFilterSync(store)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(phase()).toBe('current')
  })

  it('is dropped when the user moves to another filter', async () => {
    await startFilterSync(store)
    mocks.settings.filterPath = join(dir, 'Other-local.filter')
    expect(phase()).toBe('idle')
  })
})

describe('edit lock', () => {
  it('refuses edits from sync until the local copy is selected again', async () => {
    const edit = vi.fn(() => ({ ok: true }))
    handleFilterEdit('edit', edit)
    const call = mocks.handle.mock.calls.at(-1)![1] as (...args: unknown[]) => unknown

    expect(call({}, 1)).toEqual({ ok: true })
    await startFilterSync(store)
    expect(call({}, 1)).toMatchObject({ ok: false })
    expect(edit).toHaveBeenCalledTimes(1)
    cancelFilterSync()
    expect(call({}, 1)).toEqual({ ok: true })
  })
})
