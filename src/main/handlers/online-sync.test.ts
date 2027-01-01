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
import { parseFilterFile } from '../filter/parser'
import { addStackTier, hideSmallStacks } from '../filter/stack-tiers'
import { defaultPoeItem } from '@shared/poe-item'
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

describe('sync keeps stack sizes', () => {
  const version = (hash: string, divine: boolean): string =>
    [
      '#Online Item Filter',
      '#name:Loot',
      `#hash:${hash}`,
      '',
      'Show # $type->currency $tier->a !currency_a',
      '\tClass == "Stackable Currency"',
      `\tBaseType == ${divine ? '"Divine Orb" ' : ''}"Chaos Orb"`,
      '\tSetFontSize 45',
      '',
      'Show # $type->currency $tier->b !currency_b',
      '\tClass == "Stackable Currency"',
      '\tBaseType == "Orb of Alchemy"',
      '\tSetFontSize 30',
      '',
    ].join('\n')

  const local = (): string => readFileSync(mocks.settings.filterPath, 'utf-8')
  const online = (): string => join(dir, 'OnlineFilters', 'id1')
  const publish = (content: string): void => writeFileSync(online(), content, 'utf-8')

  function addSize(baseType: string): void {
    const filter = parseFilterFile(mocks.settings.filterPath, local())
    const edit = addStackTier(filter, { baseType, itemClass: 'Stackable Currency' }, 10, 'a')
    if (!edit.ok) throw new Error(edit.error)
    writeFileSync(mocks.settings.filterPath, edit.content, 'utf-8')
  }

  const recordEdit = (): void =>
    record({
      type: 'set-visibility',
      target: { typePath: 'currency', tier: 'b' },
      payload: { visibility: 'Hide' },
      timestamp: 1,
    })

  async function quickUpdate(content: string): Promise<unknown> {
    await invoke('check-online-update')
    publish(content)
    loaded(NEW)
    await vi.waitFor(() =>
      expect(mocks.webSend).toHaveBeenCalledWith('online-sync-state', expect.objectContaining({ phase: 'ready' })),
    )
    return invoke('quick-update-filter')
  }

  const merge = (content: string): Promise<unknown> => {
    publish(content)
    return invoke('merge-online-filter', 'Loot', online(), mocks.settings.filterPath)
  }

  const STACK = /\$type->currency->scalpelstacks->/g
  const count = (): number => local().match(STACK)?.length ?? 0

  beforeEach(async () => {
    publish(version(OLD, true))
    await invoke('import-online-filter', online(), 'Loot', dir, true)
    loadFilter(mocks.settings.filterPath)
    clearIntents()
  })

  describe.each([
    ['quick-update-filter', quickUpdate],
    ['merge-online-filter', merge],
  ])('%s', (_name, sync) => {
    it('keeps the small stack limit separate from a larger tier', async () => {
      addSize('Divine Orb')
      const orb = defaultPoeItem({ baseType: 'Divine Orb', itemClass: 'Stackable Currency' }, 2)
      const edit = hideSmallStacks(parseFilterFile(mocks.settings.filterPath, local()), orb, 1)
      if (!edit.ok) throw new Error(edit.error)
      writeFileSync(mocks.settings.filterPath, edit.content, 'utf-8')
      expect(await sync(version(NEW, true))).toMatchObject({ ok: true, unresolved: [] })
      expect(count()).toBe(2)
      expect(local()).toContain('StackSize < 2')
      expect(local()).toContain('StackSize >= 10')
    })

    it.each([false, true])('keeps a stack size (recorded edits: %s)', async (edited) => {
      addSize('Divine Orb')
      if (edited) recordEdit()

      expect(await sync(version(NEW, true))).toMatchObject({ ok: true, unresolved: [] })

      expect(local()).toContain(`#hash:${NEW}`)
      expect(count()).toBe(1)
      expect(local()).toContain('StackSize >= 10')
      expect(local().includes('Hide #')).toBe(edited)
    })

    it.each([false, true])('reports a dropped base (recorded edits: %s)', async (edited) => {
      addSize('Divine Orb')
      if (edited) recordEdit()

      expect(await sync(version(NEW, false))).toMatchObject({
        ok: true,
        unresolved: ['Removed your Divine Orb stack sizes: the updated filter no longer lists it.'],
      })
      expect(count()).toBe(0)
    })

    it('leaves a stack size gone after an undo', async () => {
      const before = local()
      addSize('Divine Orb')
      writeFileSync(mocks.settings.filterPath, before, 'utf-8')

      await sync(version(NEW, true))

      expect(local()).toContain(`#hash:${NEW}`)
      expect(count()).toBe(0)
    })
  })
})
