import type { BookmarkFolder } from './types'

/** A folder's parent, when it is a real one: same game, and not in a folder itself. Else null, and it stands alone. */
export function parentOf(folders: readonly BookmarkFolder[], folder: BookmarkFolder): BookmarkFolder | null {
  if (!folder.parentId || folder.parentId === folder.id) return null
  const parent = folders.find((f) => f.id === folder.parentId)
  if (!parent || parent.game !== folder.game) return null
  // One whose own parent is gone stands alone, so it can hold subfolders.
  return parent.parentId && folders.some((f) => f.id === parent.parentId) ? null : parent
}

export interface FolderBranch {
  folder: BookmarkFolder
  /** One level: these have no subfolders of their own. */
  subs: BookmarkFolder[]
}

const byOrder = (a: BookmarkFolder, b: BookmarkFolder) => a.order - b.order

/**
 * The folders with their subfolders, in saved order. No folder is ever left out: one whose parent is gone stands alone.
 * A subfolder is archived with its parent, so its own `archivedAt` doesn't count.
 */
export function folderTree(folders: readonly BookmarkFolder[]): FolderBranch[] {
  const branches = new Map<string, FolderBranch>()
  const subs: [BookmarkFolder, string][] = []
  for (const f of [...folders].sort(byOrder)) {
    const parent = parentOf(folders, f)
    if (parent) subs.push([f, parent.id])
    else branches.set(f.id, { folder: f, subs: [] })
  }
  for (const [f, parentId] of subs) branches.get(parentId)?.subs.push(f)
  return [...branches.values()]
}

/** How a subfolder is called where its parent doesn't show. */
export const subfolderPath = (parent: string, title: string): string => `${parent} / ${title}`
