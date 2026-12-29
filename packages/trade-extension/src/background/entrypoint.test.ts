import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import background from '../entrypoints/background'
import type { ModPools } from '../mod-pools/types'

/** The entry point itself. Not next to it: WXT takes every file there for an entry point. */

const file: ModPools = {
  schemaVersion: 1,
  ids: ['explicit.stat_1', 'explicit.stat_2'],
  unexplained: [],
  sets: [[0], []],
  bases: { 'Cobalt Jewel': ['jewel.base', 0, 1] },
  uniques: {},
  categories: {},
  unmatched: 0,
}
const text = JSON.stringify(file)
const hash = createHash('sha256').update(text).digest('hex')
const FAILURE = 'mod-pools:failure:poe1'

type Listener = (m: unknown, sender: unknown, reply: (r: unknown) => void) => boolean
let stored: Map<string, unknown>
let listener: Listener
const fetched = vi.fn()
let browserStarts = () => {}

const askForMods = () =>
  new Promise<unknown>((resolve) => {
    const item = { name: null, type: 'Cobalt Jewel', category: null, rarity: null }
    const sender = { id: 'us', url: 'https://www.pathofexile.com/trade' }
    listener({ type: 'itemMods', game: 'poe1', item }, sender, resolve)
  })

beforeEach(() => {
  // What a failed download of the release build leaves behind: both builds have the same extension id.
  stored = new Map([[FAILURE, { failedAt: Date.now() }]])
  fetched.mockClear()
  vi.stubGlobal('fetch', async (url: string) => {
    fetched(url)
    return new Response(
      url.includes('manifest') ? JSON.stringify({ schemaVersion: 1, perGameHash: { poe1: hash } }) : text,
    )
  })
  const event = { addListener: () => {} }
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (k: string) => ({ [k]: stored.get(k) }),
        set: async (o: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(o)) stored.set(k, v)
        },
        remove: async () => {},
      },
    },
    runtime: {
      id: 'us',
      getURL: (path: string) => `chrome-extension://us/${path}`,
      getManifest: () => ({ version: '0' }),
      onMessage: {
        addListener: (l: Listener) => {
          listener = l
        },
      },
      onConnect: event,
      onStartup: {
        addListener: (l: () => void) => {
          browserStarts = l
        },
      },
    },
    scripting: {},
    permissions: { onAdded: event, onRemoved: event },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('a dev build reads its own mod data, whatever the release build left in the storage they share', async () => {
  vi.stubEnv('DEV', true)
  background.main()
  expect(await askForMods()).toMatchObject({ status: 'filtered', hide: ['explicit.stat_2'] })
  expect(fetched.mock.calls.flat()).toEqual([
    'chrome-extension://us/mod-pools/mod-pools-manifest.json',
    'chrome-extension://us/mod-pools/mod-pools-poe1.json',
  ])
  expect([...stored.keys()].filter((k) => k.startsWith('mod-pools:'))).toEqual([FAILURE])
})

it('a release build waits after a failed download', async () => {
  vi.stubEnv('DEV', false)
  background.main()
  expect(await askForMods()).toEqual({ status: 'unavailable' })
  expect(fetched).not.toHaveBeenCalled()
})

it('a browser start empties the live finds of the last session', async () => {
  const find = {
    id: 'a',
    game: 'poe1',
    url: 'https://www.pathofexile.com/trade/search/Standard/abc',
    tabId: 1,
    foundAt: '',
  }
  const item = { name: '', baseType: 'Ruby Ring', rarity: '', art: null, corrupted: false, matched: [], price: null }
  stored.set('liveFinds', [{ ...find, ...item }])
  background.main()
  await new Promise((r) => setTimeout(r, 0))
  expect(stored.get('liveFinds')).toHaveLength(1)
  browserStarts()
  await vi.waitFor(() => expect(stored.get('liveFinds')).toEqual([]))
})
