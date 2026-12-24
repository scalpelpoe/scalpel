import { TREE_BASE } from '../config'
import { type AssetManifest, AssetStore } from './assets'
import type { RawTree } from './model'

/** tree/index.json: names the current files, which are otherwise cached for good. */
interface TreeIndex {
  schema: 1
  version: string
  data: string
  art: string
  /** GGG's class or ascendancy id -> its name. */
  classes: Record<string, string>
}

export interface LoadedTree {
  raw: RawTree
  art: AssetStore
}

/** The site answers a path it doesn't have with its HTML page and status 200. */
async function getFile(file: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${TREE_BASE}/${file}`, init)
  if (!res.ok) throw new Error(`${file} answered ${res.status}`)
  if (res.headers.get('Content-Type')?.includes('text/html')) throw new Error(`${file} is not on the site`)
  return res
}

/** A file cached for good. A request that raced a site deploy may have cached the HTML page under
 *  this name, so a failure asks the server once more. */
async function getHashed(file: string): Promise<Response> {
  try {
    return await getFile(file)
  } catch {
    return getFile(file, { cache: 'reload' })
  }
}

async function fetchIndex(init?: RequestInit): Promise<TreeIndex> {
  const index = (await (await getFile('index.json', init)).json()) as TreeIndex
  if (index.schema !== 1 || !index.data || !index.art || !index.classes) throw new Error('unexpected tree index')
  return index
}

async function fetchTree(index: TreeIndex): Promise<LoadedTree> {
  const json = async (file: string): Promise<unknown> => (await getHashed(file)).json()
  const [raw, manifest] = await Promise.all([json(index.data), json(index.art)])
  const art = new AssetStore(manifest as AssetManifest, async (file) => (await getHashed(file)).blob())
  return { raw: raw as RawTree, art }
}

/** One shared load; a failure is forgotten so the next caller tries again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null
  return () => {
    pending ??= load().catch((e) => {
      pending = null
      throw e
    })
    return pending
  }
}

const loadIndex = once(() => fetchIndex())

/** GGG class id -> name, small enough to load with the gear. */
export const loadClassNames = (): Promise<Record<string, string>> => loadIndex().then((i) => i.classes)

let loaded: LoadedTree | null = null

/** The current tree. An index cached from before a site deploy names files that are gone, so a
 *  failed load asks for a fresh index once. */
export const loadTree = once(async () => {
  try {
    loaded = await fetchTree(await loadIndex())
  } catch {
    loaded = await fetchTree(await fetchIndex({ cache: 'reload' }))
  }
  return loaded
})

/** The tree if it has loaded before, so opening the tab again shows it at once. */
export const treeInMemory = (): LoadedTree | null => loaded
