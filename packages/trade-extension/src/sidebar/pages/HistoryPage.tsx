import { History } from '@icon-park/react'
import { Notice } from '@renderer/overlay/Notice'
import { IP } from '@renderer/shared/icon-config'
import { useState } from 'react'
import { useStore } from 'zustand'
import type { HistoryEntry } from '../../history/store'
import { t } from '../../messages'
import { useEnv } from '../env'
import { attempt, relativeTime, useMinuteTick, usePage, useStoreStatus } from '../hooks'
import { SMALL_BTN } from '../ui/classes'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { MenuButton } from '../ui/MenuButton'
import { SearchIcon } from '../ui/SearchIcon'
import { StoreBanners } from '../ui/StoreBanners'

const targetOf = (e: HistoryEntry) => ({
  game: e.location.game,
  type: e.location.type,
  slug: e.location.slug ?? '',
  query: e.query,
  league: e.location.league,
})

/** Searches run on this site, newest first (capped by the store). */
export function HistoryPage(): JSX.Element {
  const env = useEnv()
  const status = useStoreStatus(env.history)
  const entries = useStore(env.history, (s) => s.entries)
  const { location } = usePage(env)
  useMinuteTick()
  const now = env.now()
  const usable = entries.filter((e) => e.location.slug)
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="flex flex-col gap-[8px]">
      <StoreBanners status={status} />
      {status.ready && usable.length === 0 && (
        <Notice icon={<History {...IP} size={32} />} title={t('history_empty_title')} body={t('history_empty_body')} />
      )}
      {usable.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="settings-section-title flex-1">{t('history_heading')}</div>
          <button
            type="button"
            className={`${SMALL_BTN} text-text-dim ml-auto`}
            disabled={!status.writable}
            onClick={() => setConfirming(true)}
          >
            {t('history_clear')}
          </button>
        </div>
      )}
      {usable.length > 0 && (
        <ol className="flex flex-col gap-0.5 -mx-2">
          {usable.map((e) => {
            const target = targetOf(e)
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
                      {e.location.league} · {relativeTime(e.createdAt, now)}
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
                    {
                      label: t('trade_copy_link'),
                      onClick: () => void env.copyText(env.hrefFor(target)).catch(() => {}),
                    },
                  ]}
                />
              </li>
            )
          })}
        </ol>
      )}
      {confirming && (
        <ConfirmDialog
          message={t('history_clear_confirm', { count: usable.length })}
          confirmLabel={t('history_clear')}
          onConfirm={() => attempt(() => env.history.getState().clear())}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
