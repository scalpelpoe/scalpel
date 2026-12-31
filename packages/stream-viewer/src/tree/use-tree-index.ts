import { useEffect, useState } from 'react'
import { TREE_BASE } from '../config'
import { loadIndex, type TreeIndex } from './load'

/** The hosted tree index: undefined while it loads, null when it's out of reach. */
export function useTreeIndex(): TreeIndex | null | undefined {
  const [index, setIndex] = useState<TreeIndex | null>()
  useEffect(() => {
    let live = true
    loadIndex().then(
      (loaded) => live && setIndex(loaded),
      () => live && setIndex(null),
    )
    return () => {
      live = false
    }
  }, [])
  return index
}

/** One icon's name wherever it comes from: the tree's "Art/.../VaalPact.dds" and the
 *  ".../passives/vaalpact.webp" a snapshot carries are both "vaalpact". */
export const iconKey = (path: string): string =>
  path
    .slice(path.lastIndexOf('/') + 1)
    .replace(/\.\w+$/, '')
    .toLowerCase()

export const hostedUrl = (file: string | undefined): string | null => (file ? `${TREE_BASE}/${file}` : null)
