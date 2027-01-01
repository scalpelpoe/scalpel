import { History } from '@icon-park/react'
import { Notice } from '@renderer/overlay/Notice'
import { IP } from '@renderer/shared/icon-config'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { searchHistory } from '../../history/search'
import type { HistoryEntry } from '../../history/types'
import { t } from '../../messages'
import { useEnv } from '../env'
import { timeOrDate, useMinuteTick, usePage, useStoreStatus } from '../hooks'
import { Banner } from '../ui/Banner'
import { SMALL_BTN } from '../ui/classes'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { MenuButton } from '../ui/MenuButton'
import { SearchField } from '../ui/SearchField'
import { SearchIcon } from '../ui/SearchIcon'
import { StoreBanners } from '../ui/StoreBanners'

const targetOf = (e: HistoryEntry) => ({
  game: e.location.game,
  type: e.location.type,
  slug: e.location.slug ?? '',
  query: e.query,
  league: e.location.league,
})

/** Rows drawn at first, and again each time the user gets to the end. */
const PAGE = 50

/** A button that presses itself when it scrolls into view. */
function MoreRows({ onMore }: { onMore: () => void }): JSX.Element {
  const button = useRef<HTMLButtonElement>(null)
  const more = useRef(onMore)
  more.current = onMore
  useEffect(() => {
    if (!button.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((seen) => {
      if (seen.some((s) => s.isIntersecting)) more.current()
    })
    io.observe(button.current)
    return () => io.disconnect()
  }, [])
  return (
    <button ref={button} type="button" className={`${SMALL_BTN} text-text-dim self-center`} onClick={onMore}>
      {t('history_more')}
    </button>
  )
}

/** Every search run on this site, newest first. */
export function HistoryPage(): JSX.Element {
  const env = useEnv()
  const status = useStoreStatus(env.history)
  const entries = useStore(env.history, (s) => s.entries)
  const { location } = usePage(env)
  useMinuteTick()
  const now = env.now()
  const complete = useStore(env.history, (s) => s.complete)
  const missing = useStore(env.history, (s) => s.missing)
  const [confirming, setConfirming] = useState(false)
  const [query, setQuery] = useState('')
  // A long history takes longer than a key press to search and draw.
  const searched = useDeferredValue(query.trim())
  const [limit, setLimit] = useState(PAGE)
  const usable = useMemo(() => entries.filter((e) => e.location.slug), [entries])
  const rows = useMemo(
    () => (searched ? searchHistory(usable, searched) : usable.map((entry) => ({ entry, ids: [entry.id] }))),
    [usable, searched],
  )
  // Loaded while the page is open only: after years it is too much to keep in every tab.
  useEffect(() => env.history.open(), [env])
  const search = (text: string) => {
    setQuery(text)
    setLimit(PAGE)
  }

  return (
    <div className="flex flex-col gap-[8px]">
      <StoreBanners status={status} />
      {missing && <Banner tone="warn">{t('history_missing')}</Banner>}
      {status.ready && complete && !missing && usable.length === 0 && (
        <Notice icon={<History {...IP} size={32} />} title={t('history_empty_title')} body={t('history_empty_body')} />
      )}
      {usable.length > 0 && <SearchField value={query} onChange={search} label={t('history_search')} />}
      {usable.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="settings-section-title flex-1" role="status">
            {searched ? t('history_found', { count: rows.length }) : t('history_heading')}
          </div>
          <button
            type="button"
            className={`${SMALL_BTN} text-text-dim ml-auto`}
            disabled={!status.writable || !complete}
            onClick={() => setConfirming(true)}
          >
            {t('history_clear')}
          </button>
        </div>
      )}
      {searched && complete && usable.length > 0 && rows.length === 0 && (
        <p className="p-4 text-center text-text-dim text-xs">{t('history_found_none')}</p>
      )}
      {rows.length > 0 && (
        <ol className="flex flex-col gap-0.5 -mx-2">
          {rows.slice(0, limit).map(({ entry: e, ids }) => {
            const target = targetOf(e)
            // Leagues end, but the same search can go in the one the user is in.
            const elsewhere = location?.game === target.game && location.league && location.league !== target.league
            const isCurrent = location?.slug === e.location.slug
            return (
              <li
                key={e.id}
                className="group/hist flex items-center gap-1 rounded pr-1 transition-colors duration-150 hover:bg-white/[0.06]"
              >
                <a
                  href={env.hrefFor(target)}
                  onClick={(ev) => {
                    if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
                    ev.preventDefault()
                    env.open(target)
                  }}
                  className="flex-1 min-w-0 flex items-center gap-2 px-2 py-[6px]"
                >
                  <SearchIcon
                    search={{ game: target.game, title: e.title, slug: target.slug, query: e.query }}
                    size={24}
                  />
                  <span className="flex-1 min-w-0 flex flex-col">
                    <span className={`truncate text-xs leading-5 ${isCurrent ? 'text-accent' : 'text-text'}`}>
                      {e.title}
                    </span>
                    {e.mods && (
                      <span className="truncate text-xs leading-5 text-text-dim" title={e.mods.join('\n')}>
                        {e.mods.join(', ')}
                      </span>
                    )}
                    <span className="truncate text-[10px] text-text-dim mt-px">
                      {e.location.league} · {timeOrDate(e.createdAt, now)}
                    </span>
                  </span>
                </a>
                <MenuButton
                  label={t('bookmarks_trade_menu')}
                  className="opacity-0 group-hover/hist:opacity-100 focus-within:opacity-100"
                  items={() => [
                    ...(target.type === 'search'
                      ? [{ label: t('trade_open_live'), onClick: () => env.open(target, { live: true }) }]
                      : []),
                    ...(elsewhere
                      ? [
                          {
                            label: t('history_open_in', { league: location.league }),
                            onClick: () => env.open({ ...target, league: null }),
                          },
                        ]
                      : []),
                    {
                      label: t('trade_copy_link'),
                      onClick: () => void env.copyText(env.hrefFor(target)).catch(() => {}),
                    },
                    {
                      label: t('history_remove'),
                      danger: true,
                      disabled: !status.writable || (searched !== '' && !complete),
                      // All the times it was run: an older one would take this row's place in the results.
                      onClick: () => env.history.getState().remove(ids),
                    },
                  ]}
                />
              </li>
            )
          })}
        </ol>
      )}
      {rows.length > limit && <MoreRows key={limit} onMore={() => setLimit(limit + PAGE)} />}
      {status.ready && !complete && rows.length <= limit && (
        <p className="p-2 text-center text-text-dim text-xs">{t('history_loading_older')}</p>
      )}
      {confirming && (
        <ConfirmDialog
          message={t('history_clear_confirm', { count: usable.length })}
          confirmLabel={t('history_clear')}
          onConfirm={() => env.history.getState().clear()}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
