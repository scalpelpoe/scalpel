import type { ChangeHub, KeyValueStore } from '../storage/kv'
import { createPersistedStore, type PersistedBase } from '../storage/persist'
import { type BookmarksData, KEYS, normalizeBookmarks } from '../storage/schema'
import type { Game } from '../site/location'
import type { ParsedFolder } from './bt-format'
import { folderTree, parentOf } from './tree'
import type { BookmarkFolder, BookmarkTrade } from './types'

export interface BookmarksState extends PersistedBase {
  data: BookmarksData
  /** With `parentId`, a subfolder. When that can't hold one, it is a folder of its own. */
  addFolder(game: Game, title: string, icon: string | null, parentId?: string): string
  updateFolder(id: string, patch: Partial<Pick<BookmarkFolder, 'title' | 'icon'>>): void
  archiveFolder(id: string, archived: boolean): void
  /** With its subfolders and every search in them. */
  deleteFolder(id: string): void
  /**
   * Into a folder, before one of its subfolders or at the end, or out of a folder (null).
   * Does nothing when that would make a second level.
   */
  moveFolder(id: string, parentId: string | null, before?: string | null): void
  addTrade(
    folderId: string,
    trade: Omit<BookmarkTrade, 'id' | 'folderId' | 'order' | 'completedAt'> & { completedAt?: string | null },
  ): string | null
  updateTrade(id: string, patch: Partial<Pick<BookmarkTrade, 'title' | 'query' | 'slug' | 'league'>>): void
  /** To another folder: before one of its searches, else at the end. */
  moveTrade(id: string, folderId: string, before?: string | null): void
  toggleCompleted(id: string): void
  deleteTrade(id: string): void
  reorderFolders(ids: string[]): void
  reorderTrades(folderId: string, ids: string[]): void
  /** Additive: appends new folders and trades, never touches existing ones. */
  importParsed(folders: ParsedFolder[]): { added: number }
}

export interface BookmarksDeps {
  kv: KeyValueStore
  hub: ChangeHub
  newId?: () => string
  now?: () => string
}

const defaultId = () => crypto.randomUUID()
const defaultNow = () => new Date().toISOString()

/** Reorders `items` so `ids` come first in the given order (unknown ids ignored, leftovers keep relative order), renumbering `order`. */
function reordered<T extends { id: string; order: number }>(items: T[], ids: string[]): T[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const seen = new Set<string>()
  const first: T[] = []
  for (const id of ids) {
    const it = byId.get(id)
    if (it && !seen.has(id)) {
      seen.add(id)
      first.push(it)
    }
  }
  const rest = items.filter((i) => !seen.has(i.id)).sort((a, b) => a.order - b.order)
  return [...first, ...rest].map((i, n) => (i.order === n ? i : { ...i, order: n }))
}

const nextOrder = (xs: { order: number }[]) => xs.reduce((m, x) => Math.max(m, x.order + 1), 0)

export function createBookmarksStore({ kv, hub, newId = defaultId, now = defaultNow }: BookmarksDeps) {
  return createPersistedStore<BookmarksState, BookmarksData>({
    kv,
    hub,
    key: KEYS.bookmarks,
    normalize: normalizeBookmarks,
    select: (s) => s.data,
    apply: (data) => ({ data }),
    build: (set) => {
      const mut = (fn: (d: BookmarksData) => BookmarksData) => set((s) => ({ data: fn(s.data) }))
      return {
        data: { folders: [], trades: [] },
        addFolder(game, title, icon, parentId) {
          const id = newId()
          mut((d) => {
            const folder = { id, title, game, icon, archivedAt: null, order: nextOrder(d.folders) }
            const sub = { ...folder, parentId }
            return { ...d, folders: [...d.folders, parentOf(d.folders, sub) ? sub : folder] }
          })
          return id
        },
        moveFolder: (id, parentId, before = null) =>
          mut((d) => {
            const folder = d.folders.find((f) => f.id === id)
            if (!folder || (folder.parentId ?? null) === parentId) return d
            // Its own archived mark didn't count in a folder, so it must not start to on the way out.
            const moved = { ...folder, parentId, archivedAt: null, order: nextOrder(d.folders) }
            if (parentId !== null) {
              const hasSubs = d.folders.some((f) => parentOf(d.folders, f)?.id === id)
              if (hasSubs || !parentOf(d.folders, moved)) return d
            }
            const folders = d.folders.map((f) => (f.id === id ? moved : f))
            if (before === null) return { ...d, folders }
            const subs =
              folderTree(folders)
                .find((b) => b.folder.id === parentId)
                ?.subs.map((f) => f.id) ?? []
            if (!subs.includes(before)) return { ...d, folders }
            const placed = subs.filter((s) => s !== id).flatMap((s) => (s === before ? [id, s] : [s]))
            return { ...d, folders: reordered(folders, placed) }
          }),
        updateFolder: (id, patch) =>
          mut((d) => ({ ...d, folders: d.folders.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
        archiveFolder: (id, archived) =>
          mut((d) => ({
            ...d,
            folders: d.folders.map((f) => (f.id === id ? { ...f, archivedAt: archived ? now() : null } : f)),
          })),
        deleteFolder: (id) =>
          mut((d) => {
            const gone = new Set([id])
            for (const f of d.folders) if (parentOf(d.folders, f)?.id === id) gone.add(f.id)
            return {
              folders: d.folders.filter((f) => !gone.has(f.id)),
              trades: d.trades.filter((t) => !gone.has(t.folderId)),
            }
          }),
        addTrade(folderId, trade) {
          let id: string | null = null
          mut((d) => {
            if (!d.folders.some((f) => f.id === folderId)) return d
            id = newId()
            const inFolder = d.trades.filter((t) => t.folderId === folderId)
            const t: BookmarkTrade = {
              ...trade,
              completedAt: trade.completedAt ?? null,
              id,
              folderId,
              order: nextOrder(inFolder),
            }
            return { ...d, trades: [...d.trades, t] }
          })
          return id
        },
        updateTrade: (id, patch) =>
          mut((d) => ({ ...d, trades: d.trades.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
        moveTrade: (id, folderId, before = null) =>
          mut((d) => {
            const trade = d.trades.find((t) => t.id === id)
            if (!trade || trade.folderId === folderId || !d.folders.some((f) => f.id === folderId)) return d
            const there = d.trades.filter((t) => t.folderId === folderId).sort((a, b) => a.order - b.order)
            const at = there.findIndex((t) => t.id === before)
            there.splice(at < 0 ? there.length : at, 0, { ...trade, folderId })
            const placed = new Map(there.map((t, order) => [t.id, t.order === order ? t : { ...t, order }]))
            return { ...d, trades: d.trades.map((t) => placed.get(t.id) ?? t) }
          }),
        toggleCompleted: (id) =>
          mut((d) => ({
            ...d,
            trades: d.trades.map((t) => (t.id === id ? { ...t, completedAt: t.completedAt ? null : now() } : t)),
          })),
        deleteTrade: (id) => mut((d) => ({ ...d, trades: d.trades.filter((t) => t.id !== id) })),
        reorderFolders: (ids) => mut((d) => ({ ...d, folders: reordered(d.folders, ids) })),
        reorderTrades: (folderId, ids) =>
          mut((d) => {
            const mine = reordered(
              d.trades.filter((t) => t.folderId === folderId),
              ids,
            )
            const byId = new Map(mine.map((t) => [t.id, t]))
            return { ...d, trades: d.trades.map((t) => byId.get(t.id) ?? t) }
          }),
        importParsed(parsed) {
          let added = 0
          mut((d) => {
            const folders = [...d.folders]
            const trades = [...d.trades]
            const ids = new Map<ParsedFolder, string>()
            for (const p of parsed) {
              const folderId = newId()
              ids.set(p, folderId)
              const parentId = p.into ?? (p.parent && ids.get(p.parent))
              folders.push({
                ...(parentId ? { parentId } : {}),
                ...p.folder,
                archivedAt: parentId ? null : (p.archivedAt ?? p.folder.archivedAt ?? null),
                id: folderId,
                order: nextOrder(folders),
              })
              added++
              p.trades.forEach((t, i) => {
                trades.push({ ...t, id: newId(), folderId, order: i })
                added++
              })
            }
            return { folders, trades }
          })
          return { added }
        },
      }
    },
  })
}
