import { CheckOne, Down, Drag, FolderPlus, Plus, Return } from '@icon-park/react'
import { Label } from '@renderer/components/primitives/Label'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import { useEffect, useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { serializeAll, serializeFolderExport } from '../../bookmarks/bt-format'
import type { BookmarkFolder, BookmarkTrade } from '../../bookmarks/types'
import { t } from '../../messages'
import type { Game, TradeLocation } from '../../site/location'
import { TITLE_MAX } from '../../site/search-title'
import { useEnv } from '../env'
import { attempt, usePage, useStoreStatus } from '../hooks'
import type { ContextMenuEntry } from '../ui/ContextMenu'
import { FIELD, SMALL_BTN, SMALL_ICON_BTN } from '../ui/classes'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Dialog } from '../ui/Dialog'
import { FolderIcon } from '../ui/FolderIcon'
import { MenuButton } from '../ui/MenuButton'
import { SearchIcon } from '../ui/SearchIcon'
import { ReorderList } from '../ui/ReorderList'
import { StoreBanners } from '../ui/StoreBanners'
import { type FolderDraft, FolderEditor } from './FolderEditor'
import { ExportDialog, ImportDialog, type ImportResult, ImportResultBanner } from './ImportExportDialog'

/** What a bookmark keeps of the search on screen. */
type SavedSearch = Pick<BookmarkTrade, 'game' | 'type' | 'slug' | 'query'>

export type DialogState =
  | { kind: 'new-folder' }
  | { kind: 'edit-folder'; folder: BookmarkFolder }
  | { kind: 'import'; result?: ImportResult }
  | { kind: 'export'; title: string; text: string }
  | { kind: 'rename-trade'; trade: BookmarkTrade }
  | { kind: 'save-trade'; title: string; folderId: string; search: SavedSearch }
  | { kind: 'confirm'; message: string; confirmLabel: string; run: () => void }
  | null

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order

/** The page's current search, when it is one we can save. */
function savable(loc: TradeLocation | null): (TradeLocation & { slug: string }) | null {
  return loc?.slug ? (loc as TradeLocation & { slug: string }) : null
}

/**
 * Stands in for a folder while the game has none. It isn't stored until something is saved to it or
 * it is edited, so opening the page never writes, and tabs can't each make their own.
 */
const DEFAULT_FOLDER_ID = 'default'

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
    const mine = data.folders.filter((f) => f.game === game).sort(byOrder)
    // Stored (possibly imported) folder ids are keys here: no prototype to collide with.
    const map: Record<string, BookmarkTrade[]> = Object.create(null)
    for (const tr of data.trades) (map[tr.folderId] ??= []).push(tr)
    for (const k of Object.keys(map)) map[k].sort(byOrder)
    return {
      active: mine.filter((f) => !f.archivedAt),
      archived: mine.filter((f) => f.archivedAt),
      tradesByFolder: map,
    }
  }, [data, game])

  const store = () => env.bookmarks.getState()
  /** The folders to save to: the default one when there are no others. */
  const folders: BookmarkFolder[] =
    active.length > 0 || !status.ready
      ? active
      : [{ id: DEFAULT_FOLDER_ID, title: t('bookmarks_default_folder'), game, icon: null, archivedAt: null, order: 0 }]
  const shown = showArchived ? archived : folders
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
        const id = store().addFolder(game, draft.title, draft.icon)
        setExpanded((s) => new Set(s).add(id))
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
    return (active.find((f) => f.id === last) ?? active.find((f) => expanded.has(f.id)) ?? folders[0])?.id
  }
  const saveSearch = (search: SavedSearch, title: string, pickedId: string) => {
    attempt(() => {
      // Another tab can have made a folder since the dialog opened: that one took the default's place.
      const folderId =
        pickedId === DEFAULT_FOLDER_ID
          ? (active[0]?.id ?? store().addFolder(search.game, t('bookmarks_default_folder'), null))
          : pickedId
      // Saved searches follow the league the user is in when they open them.
      if (!store().addTrade(folderId, { ...search, title, league: null })) return
      setExpanded((s) => new Set(s).add(folderId))
      const { settings, update } = env.settings.getState()
      attempt(() => update({ lastFolder: { ...settings.lastFolder, [search.game]: folderId } }))
    })
    setDialog(null)
  }
  const undoReplace = () => {
    if (replaced) attempt(() => store().updateTrade(replaced.id, replaced.was))
    setReplaced(null)
  }

  const folderMenu = (f: BookmarkFolder): ContextMenuEntry[] => {
    const w = !status.writable
    const trades = tradesByFolder[f.id] ?? []
    const exportItem = {
      label: t('folder_export'),
      onClick: () =>
        setDialog({
          kind: 'export',
          title: t('export_folder_title', { title: f.title }),
          text: serializeFolderExport(f, trades),
        }),
    }
    if (f.archivedAt)
      return [
        { label: t('folder_restore'), disabled: w, onClick: () => attempt(() => store().archiveFolder(f.id, false)) },
        exportItem,
        { divider: true },
        {
          label: t('folder_delete'),
          danger: true,
          disabled: w,
          onClick: () =>
            setDialog({
              kind: 'confirm',
              message: t('folder_delete_confirm', { title: f.title, count: trades.length }),
              confirmLabel: t('folder_delete'),
              run: () => attempt(() => store().deleteFolder(f.id)),
            }),
        },
      ]
    const editItem = {
      label: t('folder_edit'),
      disabled: w,
      onClick: () => setDialog({ kind: 'edit-folder', folder: f }),
    }
    if (f.id === DEFAULT_FOLDER_ID) return [editItem]
    return [
      editItem,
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

      {!showArchived && folders.length > 0 && (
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

      {(showArchived || folders.length > 0) && (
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
                    disabled: !folders.some((f) => isOpen(f.id)),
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
        ids={shown.map((f) => f.id)}
        onReorder={(ids) => attempt(() => store().reorderFolders(ids))}
        disabled={!status.writable}
        handle=".st-folder-grab"
        className="flex flex-col gap-1.5"
      >
        {shown.map((f) => (
          <FolderCard
            key={f.id}
            folder={f}
            trades={tradesByFolder[f.id] ?? []}
            expanded={!f.archivedAt && isOpen(f.id)}
            onToggle={() => !f.archivedAt && toggle(f.id)}
            menu={() => folderMenu(f)}
            tradeMenu={tradeMenu}
            writable={status.writable}
            canAdd={status.writable && current !== null}
            onAddCurrent={() => askToSave(f.id)}
            replacedId={replaced?.id ?? null}
            onUndoReplace={undoReplace}
            game={game}
          />
        ))}
      </ReorderList>

      {dialog?.kind === 'new-folder' && (
        <FolderEditor game={game} initial={null} onSave={saveFolder} onCancel={() => setDialog(null)} />
      )}
      {dialog?.kind === 'edit-folder' && (
        <FolderEditor
          game={dialog.folder.game}
          initial={{ title: dialog.folder.title, icon: dialog.folder.icon }}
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
      {dialog?.kind === 'save-trade' && (
        <SearchDialog
          heading={t('save_title')}
          initial={dialog.title}
          folders={folders}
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

function FolderCard({
  folder,
  trades,
  expanded,
  onToggle,
  menu,
  tradeMenu,
  writable,
  canAdd,
  onAddCurrent,
  replacedId,
  onUndoReplace,
  game,
}: {
  folder: BookmarkFolder
  trades: BookmarkTrade[]
  expanded: boolean
  onToggle: () => void
  menu: () => ContextMenuEntry[]
  tradeMenu: (tr: BookmarkTrade) => ContextMenuEntry[]
  writable: boolean
  canAdd: boolean
  onAddCurrent: () => void
  /** The bookmark that was just replaced, which offers Undo. */
  replacedId: string | null
  onUndoReplace: () => void
  game: Game
}): JSX.Element {
  const env = useEnv()
  const done = trades.filter((tr) => tr.completedAt).length
  const archived = !!folder.archivedAt
  const isDefault = folder.id === DEFAULT_FOLDER_ID
  return (
    <section
      className={`group/folder rounded border border-border bg-black/20 ${archived ? 'opacity-70' : ''}`}
      aria-label={folder.title}
    >
      <div className="flex items-center gap-1.5 px-1.5 py-1.5">
        <span
          className={`st-folder-grab text-text-dim hover:text-text ${writable && !isDefault ? 'cursor-grab' : 'hidden'}`}
          title={t('bookmarks_drag')}
          aria-hidden
        >
          <Drag size={14} theme="outline" fill="currentColor" />
        </span>
        <button
          type="button"
          aria-expanded={archived ? undefined : expanded}
          onClick={onToggle}
          className={`menu-row p-0 flex items-center gap-2 flex-1 min-w-0 text-left ${
            archived ? 'cursor-default' : ''
          }`}
        >
          <FolderIcon icon={folder.icon} size={22} />
          <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-text">{folder.title}</span>
          <InfoChip size="sm" color="var(--text-dim)">
            {done > 0 ? `${done}/${trades.length}` : trades.length}
          </InfoChip>
          {!archived && (
            <span
              className={`text-text-dim transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
              aria-hidden
            >
              <Down {...IP} size={12} />
            </span>
          )}
        </button>
        <MenuButton label={t('bookmarks_folder_menu')} items={menu} />
      </div>

      {expanded && (
        <div className="px-1.5 pb-1.5 flex flex-col gap-0.5">
          {trades.length === 0 && (
            <p className="p-2 text-center text-text-dim text-xs">
              {t(isDefault ? 'bookmarks_default_empty' : 'bookmarks_folder_empty')}
            </p>
          )}
          <ReorderList
            ids={trades.map((tr) => tr.id)}
            onReorder={(ids) => attempt(() => env.bookmarks.getState().reorderTrades(folder.id, ids))}
            disabled={!writable}
            handle=".st-trade-grab"
            className="flex flex-col gap-0.5"
          >
            {trades.map((tr) => (
              <div key={tr.id}>
                <TradeRow trade={tr} menu={() => tradeMenu(tr)} writable={writable} game={game} />
                {tr.id === replacedId && (
                  <div className="flex items-center gap-2 mt-0.5 pl-3 pr-1.5 py-[5px] rounded bg-white/[0.06] text-xs">
                    <span role="status" className="flex-1 min-w-0">
                      {t('trade_replaced')}
                    </span>
                    <button type="button" className={SMALL_BTN} onClick={onUndoReplace}>
                      {t('trade_undo')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </ReorderList>
          <button
            type="button"
            disabled={!canAdd}
            onClick={onAddCurrent}
            title={canAdd ? undefined : t('bookmarks_no_current')}
            className={`${SMALL_ICON_BTN} mt-1 justify-center`}
          >
            <Plus {...IP} size={12} />
            {t('bookmarks_add_current')}
          </button>
        </div>
      )}
    </section>
  )
}

function TradeRow({
  trade,
  menu,
  writable,
  game,
}: {
  trade: BookmarkTrade
  menu: () => ContextMenuEntry[]
  writable: boolean
  game: Game
}): JSX.Element {
  const env = useEnv()
  const target = { game: trade.game, type: trade.type, slug: trade.slug, query: trade.query, league: trade.league }
  const done = !!trade.completedAt
  return (
    <div className="group/trade flex items-center gap-1.5 rounded px-1 transition-colors duration-150 hover:bg-white/[0.06]">
      <span
        className={`st-trade-grab text-text-dim hover:text-text opacity-0 group-hover/trade:opacity-100 ${
          writable ? 'cursor-grab' : 'invisible'
        }`}
        title={t('bookmarks_drag')}
        aria-hidden
      >
        <Drag size={12} theme="outline" fill="currentColor" />
      </span>
      <a
        href={env.hrefFor(target)}
        onClick={(e) => {
          // Plain clicks go through openTrade (dead-slug recovery); modified clicks keep browser behavior.
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          env.open(target)
        }}
        className={`flex-1 min-w-0 flex items-center gap-2 py-[3px] text-xs leading-5 ${
          done ? 'text-text-dim' : 'text-text'
        }`}
      >
        <SearchIcon search={trade} />
        {done && (
          <span className="text-match shrink-0" title={t('bookmarks_trade_completed')}>
            <CheckOne {...IP} size={12} />
          </span>
        )}
        <span className={`truncate ${done ? 'line-through decoration-white/20' : ''}`}>{trade.title}</span>
        {trade.game !== game && <span className="shrink-0 text-[10px] text-text-dim">{t('bookmarks_other_game')}</span>}
      </a>
      <MenuButton
        label={t('bookmarks_trade_menu')}
        items={menu}
        className="opacity-0 group-hover/trade:opacity-100 focus-within:opacity-100"
      />
    </div>
  )
}

/** A search's title, and with `folders` also where it goes. */
function SearchDialog({
  heading,
  initial,
  folders = [],
  initialFolder = '',
  onSave,
  onCancel,
}: {
  heading: string
  initial: string
  folders?: BookmarkFolder[]
  initialFolder?: string
  onSave: (title: string, folderId: string) => void
  onCancel: () => void
}): JSX.Element {
  const [title, setTitle] = useState(initial)
  const [folderId, setFolderId] = useState(initialFolder)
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
      {folders.length > 0 && (
        <div>
          <Label htmlFor="st-folder">{t('save_folder_label')}</Label>
          <select
            id="st-folder"
            className={`${FIELD} font-[family-name:inherit]`}
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
          >
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </div>
      )}
    </Dialog>
  )
}
