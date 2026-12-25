import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userData: require('node:path').join(require('node:os').tmpdir(), `scalpel-online-sync-${Date.now()}`),
  settings: {} as Record<string, string>,
  switchInGame: vi.fn(async (_name: string, _current?: string) => {}),
  webSend: vi.fn(),
}))

vi.mock('electron', () => ({
  app: { getPath: () => mocks.userData },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}))
vi.mock('../overlay', () => ({
  switchFilterInGame: mocks.switchInGame,
  getOverlayWindow: () => ({ isDestroyed: () => false, webContents: { send: mocks.webSend } }),
}))
vi.mock('../client-log', () => ({ isWatchingClientLog: () => true }))
vi.mock('../profiles/profile-settings', () => ({
  getProfileBackedSetting: (_store: unknown, key: string) => mocks.settings[key],
}))

import { ipcMain } from 'electron'
import { getBaselineByLocalPath } from '../baselines'
import { ingestFilterLogLine } from '../client-log/filter-log'
import { clearIntents, record } from '../filter/intent-recorder'
import { loadFilter } from '../filter-state'
import { register } from './online-sync'

const OLD = 'a'.repeat(32)
const NEW = 'b'.repeat(32)
const upstream = (hash: string, extra: string): string =>
  [
    '#Online Item Filter',
    '#name:Loot',
    `#hash:${hash}`,
    '',
    'Show # $type->currency $tier->t1',
    '\tBaseType == "Divine Orb" "Chaos Orb"',
    '\tSetFontSize 45',
    '',
    'Show # $type->currency $tier->t2',
    `\tBaseType == "Orb of Alchemy" ${extra}`,
    '\tSetFontSize 30',
    '',
  ].join('\n')

let dir: string
const invoke = (channel: string, ...args: unknown[]): Promise<{ ok: boolean; stats?: { userOnly: number } }> => {
  const call = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === channel)
  if (!call) throw new Error(`handler ${channel} not registered`)
  return Promise.resolve((call[1] as (...a: unknown[]) => unknown)({}, ...args)) as never
}
const loaded = (hash: string): void =>
  ingestFilterLogLine(
    `2026/12/25 07:21:32 12 ab [INFO Client 1] [Item Filter] Finished reloading online filter id1. Result: true. Hash: ${hash}. Type: Normal. Message: `,
  )

beforeEach(async () => {
  mkdirSync(mocks.userData, { recursive: true })
  vi.mocked(ipcMain.handle).mockClear()
  register({} as Parameters<typeof register>[0])
  mocks.switchInGame.mockClear()
  mocks.webSend.mockClear()
  dir = mkdtempSync(join(tmpdir(), 'scalpel-online-'))
  mkdirSync(join(dir, 'OnlineFilters'))
  const online = join(dir, 'OnlineFilters', 'id1')
  writeFileSync(online, upstream(OLD, '"Orb of Fusing"'))
  await invoke('import-online-filter', online, 'Loot', dir)
  mocks.settings = { filterDir: dir, filterPath: join(dir, 'Loot-local.filter') }
  loadFilter(mocks.settings.filterPath)
  clearIntents()
})

describe('sync then apply', () => {
  it('replays edits on the new version and sends one command per click', async () => {
    record({
      type: 'move-basetype',
      target: { typePath: 'currency', tier: 't2' },
      payload: { value: 'Chaos Orb', fromTier: 't1' },
      timestamp: 1,
    })

    await invoke('check-online-update')
    writeFileSync(join(dir, 'OnlineFilters', 'id1'), upstream(NEW, '"Orb of Regret"'))
    loaded(NEW)
    await vi.waitFor(() =>
      expect(mocks.webSend).toHaveBeenCalledWith('online-sync-state', expect.objectContaining({ phase: 'ready' })),
    )
    const result = await invoke('quick-update-filter')

    expect(result).toMatchObject({ ok: true, stats: { userOnly: 1 }, unresolved: [] })
    expect(mocks.switchInGame.mock.calls).toEqual([['Loot'], ['Loot-local']])
    const local = readFileSync(mocks.settings.filterPath, 'utf-8')
    expect(local).toContain('#name: Loot-local')
    expect(local).toContain(`#hash:${NEW}`)
    const [t1, t2] = local.split('\n').filter((l) => l.includes('BaseType'))
    expect(t1).not.toContain('Chaos Orb')
    expect(t2).toContain('Chaos Orb')
    expect(t2).toContain('Orb of Regret')
    expect(getBaselineByLocalPath(mocks.settings.filterPath)?.content).toContain(NEW)
    expect(await invoke('online-sync-status')).toEqual({ hasOnlineSource: true, updateAvailable: false, phase: 'idle' })
  })
})
