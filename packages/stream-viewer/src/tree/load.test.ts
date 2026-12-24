import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../test-helpers'

const index = (data: string) => ({
  schema: 1,
  version: '1_0',
  data,
  art: 'art.1.json',
  classes: { Shadow1: 'Assassin' },
})
const files: Record<string, unknown> = {}
// What the site sends for a file it doesn't have.
const html = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
/** Files whose cached copy is that page. */
const stale = new Set<string>()
const fetched = vi.fn(async (url: string, init?: RequestInit) => {
  const name = url.slice(url.lastIndexOf('/') + 1)
  if (stale.has(name) && init?.cache !== 'reload') return html()
  return name in files ? jsonResponse(files[name]) : html()
})

let load: typeof import('./load')
beforeEach(async () => {
  for (const key of Object.keys(files)) delete files[key]
  Object.assign(files, {
    'index.json': index('data.1.json'),
    'data.1.json': { nodes: {} },
    'art.1.json': { assets: {}, disabled: {}, lods: {} },
  })
  stale.clear()
  fetched.mockClear()
  vi.stubGlobal('fetch', fetched)
  vi.resetModules()
  load = await import('./load')
})
afterEach(() => vi.unstubAllGlobals())

describe('loading the hosted tree', () => {
  it('shares one load between callers', async () => {
    const [a, b] = await Promise.all([load.loadTree(), load.loadTree()])
    expect(a).toBe(b)
    expect(await load.loadClassNames()).toEqual({ Shadow1: 'Assassin' })
    expect(fetched).toHaveBeenCalledTimes(3)
  })

  it('tries again after a failure', async () => {
    const saved = files['index.json']
    delete files['index.json']
    await expect(load.loadTree()).rejects.toThrow('not on the site')
    files['index.json'] = saved
    await expect(load.loadTree()).resolves.toBeTruthy()
  })

  it('gets past a page cached in place of a tree file', async () => {
    stale.add('data.1.json')
    await expect(load.loadTree()).resolves.toMatchObject({ raw: { nodes: {} } })
  })

  it('asks for a fresh index when the cached one names files a deploy removed', async () => {
    await load.loadClassNames()
    delete files['data.1.json']
    files['data.2.json'] = { nodes: {} }
    files['index.json'] = index('data.2.json')
    await expect(load.loadTree()).resolves.toBeTruthy()
    expect(fetched).toHaveBeenCalledWith(expect.stringContaining('index.json'), { cache: 'reload' })
  })
})
