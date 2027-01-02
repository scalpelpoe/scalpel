import { CheckOne, Down, Drag, Plus } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import type { FolderBranch } from '../../bookmarks/tree'
import type { BookmarkFolder, BookmarkTrade } from '../../bookmarks/types'
import { t } from '../../messages'
import type { Game } from '../../site/location'
import { useEnv } from '../env'
import { attempt } from '../hooks'
import { SMALL_BTN, SMALL_ICON_BTN } from '../ui/classes'
import type { ContextMenuEntry } from '../ui/ContextMenu'
import { ZONE_HEAD, zoneItemProps, zoneProps } from '../ui/drop-zone'
import { FolderIcon } from '../ui/FolderIcon'
import { MenuButton } from '../ui/MenuButton'
import { ReorderList } from '../ui/ReorderList'
import { SearchIcon } from '../ui/SearchIcon'

/**
 * Stands in for a folder while the game has none. It isn't stored until something is saved to it or
 * it is edited, so opening the page never writes, and tabs can't each make their own.
 */
export const DEFAULT_FOLDER_ID = 'default'

/** Puts the icon of a search in a subfolder under the subfolder's name. */
const NESTED = 'pl-[22px]'

/** What a folder needs to draw its lists, the same for every folder. */
interface ListProps {
  tradesByFolder: Record<string, BookmarkTrade[]>
  isOpen: (id: string) => boolean
  onToggle: (id: string) => void
  onOpen: (id: string) => void
  folderMenu: (f: BookmarkFolder) => ContextMenuEntry[]
  tradeMenu: (tr: BookmarkTrade) => ContextMenuEntry[]
  writable: boolean
  /** The bookmark that was just replaced, which offers Undo. */
  replacedId: string | null
  onUndoReplace: () => void
  game: Game
}

const countOf = (done: number, all: number): string => (done > 0 ? `${done}/${all}` : `${all}`)

/** A folder on the Bookmarks page, with its subfolders and searches. */
export function FolderCard({
  branch,
  canAdd,
  onAddCurrent,
  ...rest
}: ListProps & {
  branch: FolderBranch
  canAdd: boolean
  onAddCurrent: () => void
}): JSX.Element {
  const env = useEnv()
  const { folder } = branch
  const { tradesByFolder, writable } = rest
  const trades = tradesByFolder[folder.id] ?? []
  const all = [folder, ...branch.subs].flatMap((f) => tradesByFolder[f.id] ?? [])
  const done = all.filter((tr) => tr.completedAt).length
  const archived = !!folder.archivedAt
  const expanded = !archived && rest.isOpen(folder.id)
  const isDefault = folder.id === DEFAULT_FOLDER_ID
  return (
    <section
      className={`group/folder rounded border border-border bg-black/20 ${archived ? 'opacity-70' : ''}`}
      aria-label={folder.title}
      {...zoneProps(folder.id, ['search', 'folder'])}
    >
      <div className="flex items-center gap-1.5 px-1.5 py-1.5" {...ZONE_HEAD}>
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
          onClick={() => !archived && rest.onToggle(folder.id)}
          className={`menu-row p-0 flex items-center gap-2 flex-1 min-w-0 text-left ${
            archived ? 'cursor-default' : ''
          }`}
        >
          <FolderIcon icon={folder.icon} size={22} />
          <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-text">{folder.title}</span>
          <InfoChip size="sm" color="var(--text-dim)">
            {countOf(done, all.length)}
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
        <MenuButton label={t('bookmarks_folder_menu')} items={() => rest.folderMenu(folder)} />
      </div>

      {expanded && (
        <div className="px-1.5 pb-1.5 flex flex-col gap-0.5">
          {branch.subs.length > 0 && (
            <ReorderList
              ids={branch.subs.map((s) => s.id)}
              onReorder={(ids) => attempt(() => env.bookmarks.getState().reorderFolders(ids))}
              disabled={!writable}
              handle=".st-sub-grab"
              transfer={{
                kind: 'folder',
                zone: folder.id,
                onDrop: (id, to, before) => attempt(() => env.bookmarks.getState().moveFolder(id, to, before)),
                onHold: rest.onOpen,
              }}
              className="flex flex-col gap-0.5"
            >
              {branch.subs.map((s) => (
                <Subfolder key={s.id} folder={s} {...rest} />
              ))}
            </ReorderList>
          )}
          {trades.length === 0 && branch.subs.length === 0 && (
            <p className="p-2 text-center text-text-dim text-xs">
              {t(isDefault ? 'bookmarks_default_empty' : 'bookmarks_folder_empty')}
            </p>
          )}
          <TradeList folderId={folder.id} trades={trades} {...rest} />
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

/** A plain row, not a card in a card: the panel can be 280px wide. */
function Subfolder({ folder, ...rest }: ListProps & { folder: BookmarkFolder }): JSX.Element {
  const { writable } = rest
  const trades = rest.tradesByFolder[folder.id] ?? []
  const open = rest.isOpen(folder.id)
  const done = trades.filter((tr) => tr.completedAt).length
  return (
    <section aria-label={folder.title} {...zoneProps(folder.id, ['search'])} {...zoneItemProps(folder.id)}>
      <div
        className="group/sub flex items-center gap-1.5 rounded px-1 transition-colors duration-150 hover:bg-white/[0.06]"
        {...ZONE_HEAD}
      >
        <span
          className={`st-sub-grab text-text-dim hover:text-text opacity-0 group-hover/sub:opacity-100 ${
            writable ? 'cursor-grab' : 'invisible'
          }`}
          title={t('bookmarks_drag')}
          aria-hidden
        >
          <Drag size={12} theme="outline" fill="currentColor" />
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => rest.onToggle(folder.id)}
          className="menu-row p-0 flex items-center gap-2 flex-1 min-w-0 text-left py-[3px] hover:bg-transparent"
        >
          <span
            className={`w-[22px] h-[22px] shrink-0 flex items-center justify-center text-text-dim transition-transform duration-150 ${
              open ? '' : '-rotate-90'
            }`}
            aria-hidden
          >
            <Down {...IP} size={12} />
          </span>
          <span className="truncate text-xs leading-5 font-semibold text-text">{folder.title}</span>
          <span className="shrink-0 text-xs leading-5 text-text-dim">{countOf(done, trades.length)}</span>
        </button>
        <MenuButton
          label={t('bookmarks_subfolder_menu')}
          items={() => rest.folderMenu(folder)}
          className="opacity-0 group-hover/sub:opacity-100 focus-within:opacity-100"
        />
      </div>
      {open && (
        <div className="relative mt-0.5">
          {/* Down from the middle of the arrow. */}
          <span className="absolute top-0 bottom-0 left-[32px] w-px bg-white/[0.12] pointer-events-none" aria-hidden />
          {trades.length === 0 && (
            <p className="pl-[52px] py-[3px] text-xs leading-5 text-text-dim">{t('bookmarks_subfolder_empty')}</p>
          )}
          <TradeList folderId={folder.id} trades={trades} nested {...rest} />
        </div>
      )}
    </section>
  )
}

function TradeList({
  folderId,
  trades,
  nested = false,
  onOpen,
  tradeMenu,
  writable,
  replacedId,
  onUndoReplace,
  game,
}: ListProps & { folderId: string; trades: BookmarkTrade[]; nested?: boolean }): JSX.Element {
  const env = useEnv()
  return (
    <ReorderList
      ids={trades.map((tr) => tr.id)}
      onReorder={(ids) => attempt(() => env.bookmarks.getState().reorderTrades(folderId, ids))}
      disabled={!writable}
      handle=".st-trade-grab"
      transfer={{
        kind: 'search',
        zone: folderId,
        onDrop: (id, to, before) => attempt(() => env.bookmarks.getState().moveTrade(id, to, before)),
        onHold: onOpen,
      }}
      className={`flex flex-col gap-0.5 ${nested ? '[--drop-inset:44px]' : ''}`}
    >
      {trades.map((tr) => (
        <div key={tr.id} {...zoneItemProps(tr.id)}>
          <TradeRow trade={tr} menu={() => tradeMenu(tr)} writable={writable} game={game} nested={nested} />
          {tr.id === replacedId && (
            <div className="flex items-center gap-2 mt-0.5 pl-3 pr-1.5 py-[5px] rounded bg-white/[0.06] text-xs">
              <span role="status" className={`flex-1 min-w-0 ${nested ? NESTED : ''}`}>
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
  )
}

function TradeRow({
  trade,
  menu,
  writable,
  game,
  nested,
}: {
  trade: BookmarkTrade
  menu: () => ContextMenuEntry[]
  writable: boolean
  game: Game
  nested: boolean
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
          nested ? NESTED : ''
        } ${done ? 'text-text-dim' : 'text-text'}`}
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
