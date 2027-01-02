import { FolderPlus, Plus, Return } from '@icon-park/react'
import { Label } from '@renderer/components/primitives/Label'
import { IP } from '@renderer/shared/icon-config'
import { useEffect, useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { serializeAll, serializeBranch } from '../../bookmarks/bt-format'
import { type FolderBranch, folderTree, subfolderPath } from '../../bookmarks/tree'
import type { BookmarkFolder, BookmarkTrade } from '../../bookmarks/types'
import { t } from '../../messages'
import type { TradeLocation } from '../../site/location'
import { TITLE_MAX } from '../../site/search-title'
import { useEnv } from '../env'
import { attempt, usePage, useStoreStatus } from '../hooks'
import type { ContextMenuEntry } from '../ui/ContextMenu'
import { FIELD, SMALL_BTN, SMALL_ICON_BTN } from '../ui/classes'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Dialog } from '../ui/Dialog'
import { MenuButton } from '../ui/MenuButton'
import { ReorderList } from '../ui/ReorderList'
import { StoreBanners } from '../ui/StoreBanners'
import { DEFAULT_FOLDER_ID, FolderCard } from './FolderCard'
import { type FolderDraft, FolderEditor } from './FolderEditor'
import { ExportDialog, ImportDialog, type ImportResult, ImportResultBanner } from './ImportExportDialog'

/** What a bookmark keeps of the search on screen. */
type SavedSearch = Pick<BookmarkTrade, 'game' | 'type' | 'slug' | 'query'>

export type DialogState =
  | { kind: 'new-folder'; parent?: BookmarkFolder }
  | { kind: 'edit-folder'; folder: BookmarkFolder }
  | { kind: 'import'; result?: ImportResult }
  | { kind: 'export'; title: string; text: string }
  | { kind: 'rename-trade'; trade: BookmarkTrade }
  | { kind: 'move-trade'; trade: BookmarkTrade }
  | { kind: 'move-folder'; folder: BookmarkFolder }
  | { kind: 'save-trade'; title: string; folderId: string; search: SavedSearch }
  | { kind: 'confirm'; message: string; confirmLabel: string; run: () => void }
  | null

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order

/** A folder to pick in a dialog. */
interface Place {
  id: string
  title: string
}

/** In the list of a folder to move: not in a folder. */
const NO_FOLDER = ''

/** The page's current search, when it is one we can save. */
function savable(loc: TradeLocation | null): (TradeLocation & { slug: string }) | null {
  return loc?.slug ? (loc as TradeLocation & { slug: string }) : null
}

/** How long a replaced bookmark offers Undo. */
const UNDO_MS = 8_000

export interface BookmarksPageProps {
  /** Story and test hooks for the initial view. */
  initialDialog?: DialogState
  initialArchived?: boolean
  initialExpanded?: string[]
}

export function BookmarksPage({
  initialDialog = null,
  initialArchived = false,
  initialExpanded = [],
}: BookmarksPageProps): JSX.Element {
  const env = useEnv()
  const status = useStoreStatus(env.bookmarks)
  const data = useStore(env.bookmarks, (s) => s.data)
  const { location, game } = usePage(env)
  const [showArchived, setShowArchived] = useState(initialArchived)
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set([...env.layout.getState().openFolders, ...initialExpanded]),
  )
  // Kept in the layout so the folder is still open on the page a bookmark loads.
  useEffect(() => env.layout.getState().set({ openFolders: [...expanded] }), [env.layout, expanded])
  const [defaultOpen, setDefaultOpen] = useState(true)
  const [dialog, setDialog] = useState<DialogState>(initialDialog)
  const [imported, setImported] = useState<ImportResult | null>(null)
  /** The bookmark just replaced, and what it was. */
  const [replaced, setReplaced] = useState<{
    id: string
    was: Pick<BookmarkTrade, 'slug' | 'query' | 'league'>
  } | null>(null)
  useEffect(() => {
    if (!replaced) return
    const timer = setTimeout(() => setReplaced(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [replaced])

  const { active, archived, tradesByFolder } = useMemo(() => {
    const mine = folderTree(data.folders.filter((f) => f.game === game))
    // Stored (possibly imported) folder ids are keys here: no prototype to collide with.
    const map: Record<string, BookmarkTrade[]> = Object.create(null)
    for (const tr of data.trades) (map[tr.folderId] ??= []).push(tr)
    for (const k of Object.keys(map)) map[k].sort(byOrder)
    return {
      active: mine.filter((b) => !b.folder.archivedAt),
      archived: mine.filter((b) => b.folder.archivedAt),
      tradesByFolder: map,
    }
  }, [data, game])

  const store = () => env.bookmarks.getState()
  /** The folders to save to: the default one when there are no others. */
  const branches: FolderBranch[] =
    active.length > 0 || !status.ready
      ? active
      : [
          {
            subs: [],
            folder: {
              id: DEFAULT_FOLDER_ID,
              title: t('bookmarks_default_folder'),
              game,
              icon: null,
              archivedAt: null,
              order: 0,
            },
          },
        ]
  const shown = showArchived ? archived : branches
  /** Everywhere a search can go, a subfolder under its full name. */
  const places: Place[] = branches.flatMap(({ folder, subs }) => [
    { id: folder.id, title: folder.title },
    ...subs.map((s) => ({ id: s.id, title: subfolderPath(folder.title, s.title) })),
  ])
  const parentId = (id: string) => active.find((b) => b.subs.some((s) => s.id === id))?.folder.id
  /** Opens a folder, and the one it is in. */
  const reveal = (id: string) =>
    setExpanded((s) => {
      const parent = parentId(id)
      return new Set([...s, id, ...(parent ? [parent] : [])])
    })
  const isOpen = (id: string) => (id === DEFAULT_FOLDER_ID ? defaultOpen : expanded.has(id))
  const toggle = (id: string) => {
    if (id === DEFAULT_FOLDER_ID) return setDefaultOpen((open) => !open)
    setExpanded((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const saveFolder = (draft: FolderDraft) => {
    if (dialog?.kind === 'edit-folder' && dialog.folder.id !== DEFAULT_FOLDER_ID)
      attempt(() => store().updateFolder(dialog.folder.id, draft))
    else
      attempt(() => {
        // Another tab can have archived the folder since: then it is a folder of its own.
        const wanted = dialog?.kind === 'new-folder' ? dialog.parent?.id : undefined
        const parent = active.find((b) => b.folder.id === wanted)?.folder.id
        const id = store().addFolder(game, draft.title, draft.icon, parent)
        setExpanded((s) => new Set([...s, id, ...(parent ? [parent] : [])]))
      })
    setDialog(null)
  }

  const exportAll = () => {
    setDialog({ kind: 'export', title: t('export_title'), text: serializeAll(data) })
  }

  const current = savable(location)
  /** The query of the page's search; an exchange page has none, whatever search came before it. */
  const currentQuery = () => (current?.type === 'search' ? env.getQuery() : null)
  /** Asks for a title and folder. The search is taken now, as the page can move on behind the dialog. */
  const askToSave = (folderId: string) => {
    if (!current) return
    const { game, type, slug } = current
    setDialog({
      kind: 'save-trade',
      title: env.recommendTitle(),
      folderId,
      search: { game, type, slug, query: currentQuery() },
    })
  }
  /** Where the button on top saves: the folder used last, else the first open one, else the first. */
  const defaultFolder = () => {
    const last = env.settings.getState().settings.lastFolder[game]
    const open = (id: string) => expanded.has(id) && expanded.has(parentId(id) ?? id)
    return (places.find((p) => p.id === last) ?? places.find((p) => open(p.id)) ?? places[0])?.id
  }
  const saveSearch = (search: SavedSearch, title: string, pickedId: string) => {
    attempt(() => {
      // Another tab can have made a folder since the dialog opened: that one took the default's place.
      const folderId =
        pickedId === DEFAULT_FOLDER_ID
          ? (active[0]?.folder.id ?? store().addFolder(search.game, t('bookmarks_default_folder'), null))
          : pickedId
      // Saved searches follow the league the user is in when they open them.
      if (!store().addTrade(folderId, { ...search, title, league: null })) return
      reveal(folderId)
      const { settings, update } = env.settings.getState()
      attempt(() => update({ lastFolder: { ...settings.lastFolder, [search.game]: folderId } }))
    })
    setDialog(null)
  }
  const undoReplace = () => {
    if (replaced) attempt(() => store().updateTrade(replaced.id, replaced.was))
    setReplaced(null)
  }

  const deleteItem = (f: BookmarkFolder, label: string): ContextMenuEntry => {
    const inside = [f.id, ...(shown.find((b) => b.folder.id === f.id)?.subs.map((s) => s.id) ?? [])]
    return {
      label,
      danger: true,
      disabled: !status.writable,
      onClick: () =>
        setDialog({
          kind: 'confirm',
          message: t('folder_delete_confirm', {
            title: f.title,
            count: inside.reduce((n, id) => n + (tradesByFolder[id]?.length ?? 0), 0),
          }),
          confirmLabel: label,
          run: () => attempt(() => store().deleteFolder(f.id)),
        }),
    }
  }

  const subfolderMenu = (f: BookmarkFolder): ContextMenuEntry[] => {
    const w = !status.writable
    return [
      { label: t('bookmarks_add_current'), disabled: w || !current, onClick: () => askToSave(f.id) },
      { label: t('trade_rename'), disabled: w, onClick: () => setDialog({ kind: 'edit-folder', folder: f }) },
      { label: t('bookmarks_move'), disabled: w, onClick: () => setDialog({ kind: 'move-folder', folder: f }) },
      { divider: true },
      deleteItem(f, t('subfolder_delete')),
    ]
  }

  const folderMenu = (f: BookmarkFolder): ContextMenuEntry[] => {
    if (parentId(f.id)) return subfolderMenu(f)
    const w = !status.writable
    const branch = shown.find((b) => b.folder.id === f.id) ?? { folder: f, subs: [] }
    const exportItem = {
      label: t('folder_export'),
      onClick: () =>
        setDialog({
          kind: 'export',
          title: t('export_folder_title', { title: f.title }),
          text: serializeBranch(branch, tradesByFolder),
        }),
    }
    if (f.archivedAt)
      return [
        { label: t('folder_restore'), disabled: w, onClick: () => attempt(() => store().archiveFolder(f.id, false)) },
        exportItem,
        { divider: true },
        deleteItem(f, t('folder_delete')),
      ]
    const editItem = {
      label: t('folder_edit'),
      disabled: w,
      onClick: () => setDialog({ kind: 'edit-folder', folder: f }),
    }
    if (f.id === DEFAULT_FOLDER_ID) return [editItem]
    return [
      { label: t('folder_new_sub'), disabled: w, onClick: () => setDialog({ kind: 'new-folder', parent: f }) },
      editItem,
      {
        label: t('bookmarks_move'),
        // One level only, so a folder with subfolders stays where it is.
        disabled: w || branch.subs.length > 0 || active.length < 2,
        onClick: () => setDialog({ kind: 'move-folder', folder: f }),
      },
      exportItem,
      { divider: true },
      { label: t('folder_archive'), disabled: w, onClick: () => attempt(() => store().archiveFolder(f.id, true)) },
    ]
  }

  const tradeMenu = (tr: BookmarkTrade): ContextMenuEntry[] => {
    const w = !status.writable
    const target = { game: tr.game, type: tr.type, slug: tr.slug, query: tr.query, league: tr.league }
    return [
      ...(tr.type === 'search'
        ? [{ label: t('trade_open_live'), onClick: () => env.open(target, { live: true }) }]
        : []),
      { label: t('trade_copy_link'), onClick: () => void env.copyText(env.hrefFor(target)).catch(() => {}) },
      {
        label: t('trade_update_location'),
        // A search slug can't stand in for an exchange one, or across games.
        disabled: w || !current || current.game !== tr.game || current.type !== tr.type,
        onClick: () =>
          current &&
          attempt(() => {
            store().updateTrade(tr.id, { slug: current.slug, query: currentQuery(), league: null })
            setReplaced({ id: tr.id, was: { slug: tr.slug, query: tr.query, league: tr.league } })
          }),
      },
      {
        label: tr.completedAt ? t('trade_uncomplete') : t('trade_complete'),
        disabled: w,
        onClick: () => attempt(() => store().toggleCompleted(tr.id)),
      },
      { label: t('trade_rename'), disabled: w, onClick: () => setDialog({ kind: 'rename-trade', trade: tr }) },
      {
        label: t('bookmarks_move'),
        disabled: w || places.length < 2,
        onClick: () => setDialog({ kind: 'move-trade', trade: tr }),
      },
      { divider: true },
      {
        label: t('trade_delete'),
        danger: true,
        disabled: w,
        onClick: () =>
          setDialog({
            kind: 'confirm',
            message: t('trade_delete_confirm', { title: tr.title }),
            confirmLabel: t('trade_delete'),
            run: () => attempt(() => store().deleteTrade(tr.id)),
          }),
      },
    ]
  }

  return (
    <div className="flex flex-col gap-[8px]">
      <StoreBanners status={status} />
      {imported && <ImportResultBanner result={imported} onDismiss={() => setImported(null)} />}

      {!showArchived && branches.length > 0 && (
        <button
          type="button"
          disabled={!status.writable || !current}
          onClick={() => askToSave(defaultFolder() ?? '')}
          title={current ? undefined : t('bookmarks_no_current')}
          className="primary w-full px-3 py-[8px] text-[12px] inline-flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-default"
        >
          <Plus {...IP} size={12} />
          {t('bookmarks_save_search')}
        </button>
      )}

      {(showArchived || branches.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="settings-section-title flex-1">
            {t(showArchived ? 'bookmarks_archived_heading' : 'bookmarks_folders_heading')}
          </div>
          {showArchived ? (
            <button type="button" className={`${SMALL_ICON_BTN} ml-auto`} onClick={() => setShowArchived(false)}>
              <Return {...IP} size={12} />
              {t('bookmarks_hide_archived')}
            </button>
          ) : (
            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                className={SMALL_ICON_BTN}
                disabled={!status.writable}
                onClick={() => setDialog({ kind: 'new-folder' })}
              >
                <FolderPlus {...IP} size={12} />
                {t('bookmarks_new_folder')}
              </button>
              <MenuButton
                label={t('bookmarks_more')}
                items={() => [
                  {
                    label: t('bookmarks_import'),
                    disabled: !status.writable,
                    onClick: () => setDialog({ kind: 'import' }),
                  },
                  { label: t('bookmarks_export_all'), disabled: !status.ready, onClick: exportAll },
                  { divider: true },
                  {
                    label: t('bookmarks_show_archived', { count: archived.length }),
                    disabled: archived.length === 0,
                    onClick: () => setShowArchived(true),
                  },
                  {
                    label: t('bookmarks_collapse_all'),
                    disabled: !branches.some((b) => isOpen(b.folder.id)),
                    onClick: () => {
                      setExpanded(new Set())
                      setDefaultOpen(false)
                    },
                  },
                ]}
              />
            </div>
          )}
        </div>
      )}

      {showArchived && archived.length === 0 && (
        <p className="p-4 text-center text-text-dim text-xs">{t('bookmarks_archived_empty')}</p>
      )}

      <ReorderList
        ids={shown.map((b) => b.folder.id)}
        onReorder={(ids) => attempt(() => store().reorderFolders(ids))}
        disabled={!status.writable}
        handle=".st-folder-grab"
        className="flex flex-col gap-1.5"
      >
        {shown.map((b) => (
          <FolderCard
            key={b.folder.id}
            branch={b}
            tradesByFolder={tradesByFolder}
            isOpen={isOpen}
            onToggle={toggle}
            onOpen={reveal}
            folderMenu={folderMenu}
            tradeMenu={tradeMenu}
            writable={status.writable}
            canAdd={status.writable && current !== null}
            onAddCurrent={() => askToSave(b.folder.id)}
            replacedId={replaced?.id ?? null}
            onUndoReplace={undoReplace}
            game={game}
          />
        ))}
      </ReorderList>

      {dialog?.kind === 'new-folder' && (
        <FolderEditor
          game={game}
          initial={null}
          sub={dialog.parent !== undefined}
          onSave={saveFolder}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'edit-folder' && (
        <FolderEditor
          game={dialog.folder.game}
          initial={{ title: dialog.folder.title, icon: dialog.folder.icon }}
          sub={parentId(dialog.folder.id) !== undefined}
          onSave={saveFolder}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportDialog
          initialResult={dialog.result}
          onClose={() => setDialog(null)}
          onImported={(r) => {
            setImported(r)
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'export' && (
        <ExportDialog title={dialog.title} text={dialog.text} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'rename-trade' && (
        <SearchDialog
          heading={t('rename_title')}
          initial={dialog.trade.title}
          onCancel={() => setDialog(null)}
          onSave={(title) => {
            attempt(() => store().updateTrade(dialog.trade.id, { title }))
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'move-trade' && (
        <MoveDialog
          title={dialog.trade.title}
          places={places}
          from={dialog.trade.folderId}
          onCancel={() => setDialog(null)}
          onMove={(to) => {
            attempt(() => {
              store().moveTrade(dialog.trade.id, to)
              reveal(to)
            })
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'move-folder' && (
        <MoveDialog
          title={dialog.folder.title}
          places={[
            { id: NO_FOLDER, title: t('move_no_folder') },
            ...active
              .filter((b) => b.folder.id !== dialog.folder.id)
              .map(({ folder: { id, title } }) => ({ id, title })),
          ]}
          from={parentId(dialog.folder.id) ?? NO_FOLDER}
          onCancel={() => setDialog(null)}
          onMove={(to) => {
            attempt(() => {
              store().moveFolder(dialog.folder.id, to === NO_FOLDER ? null : to)
              if (to !== NO_FOLDER) reveal(to)
            })
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'save-trade' && (
        <SearchDialog
          heading={t('save_title')}
          initial={dialog.title}
          places={places}
          initialFolder={dialog.folderId}
          onCancel={() => setDialog(null)}
          onSave={(title, folderId) => saveSearch(dialog.search, title, folderId)}
        />
      )}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog
          message={dialog.message}
          confirmLabel={dialog.confirmLabel}
          onConfirm={dialog.run}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

/** A search's title, and with `places` also where it goes. */
function SearchDialog({
  heading,
  initial,
  places = [],
  initialFolder = '',
  onSave,
  onCancel,
}: {
  heading: string
  initial: string
  places?: Place[]
  initialFolder?: string
  onSave: (title: string, folderId: string) => void
  onCancel: () => void
}): JSX.Element {
  const [title, setTitle] = useState(initial)
  const [picked, setPicked] = useState(initialFolder)
  // Another tab can delete or archive the picked folder while this is open.
  const folderId = (places.find((p) => p.id === picked) ?? places[0])?.id ?? ''
  const ok = title.trim().length > 0
  const save = () => ok && onSave(title.trim(), folderId)
  return (
    <Dialog
      title={heading}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className={SMALL_BTN} onClick={onCancel}>
            {t('editor_cancel')}
          </button>
          <button type="button" className={`primary ${SMALL_BTN}`} disabled={!ok} onClick={save}>
            {t('editor_save')}
          </button>
        </>
      }
    >
      <div>
        <Label htmlFor="st-title">{t('rename_label')}</Label>
        <input
          id="st-title"
          type="text"
          className={FIELD}
          value={title}
          maxLength={TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // Cancel the keypress too: focus returns to the opener on close, which would take it as a click.
            e.preventDefault()
            save()
          }}
        />
      </div>
      {places.length > 0 && <PlaceField places={places} value={folderId} onChange={setPicked} />}
    </Dialog>
  )
}

function PlaceField({
  places,
  value,
  onChange,
}: {
  places: Place[]
  value: string
  onChange: (id: string) => void
}): JSX.Element {
  return (
    <div>
      <Label htmlFor="st-folder">{t('save_folder_label')}</Label>
      <select
        id="st-folder"
        className={`${FIELD} font-[family-name:inherit]`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Where a search or a subfolder goes. */
function MoveDialog({
  title,
  places,
  from,
  onMove,
  onCancel,
}: {
  title: string
  places: Place[]
  from: string
  onMove: (to: string) => void
  onCancel: () => void
}): JSX.Element {
  const [picked, setPicked] = useState(from)
  // Another tab can delete or archive the picked folder while this is open.
  const to = places.some((p) => p.id === picked) ? picked : from
  return (
    <Dialog
      title={t('move_title', { title })}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className={SMALL_BTN} onClick={onCancel}>
            {t('editor_cancel')}
          </button>
          <button type="button" className={`primary ${SMALL_BTN}`} disabled={to === from} onClick={() => onMove(to)}>
            {t('move_submit')}
          </button>
        </>
      }
    >
      <PlaceField places={places} value={to} onChange={setPicked} />
    </Dialog>
  )
}
