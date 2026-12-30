import { Lightning } from '@icon-park/react'
import { Notice } from '@renderer/overlay/Notice'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import { useStore } from 'zustand'
import type { LiveFind } from '../../live-finds/types'
import { t } from '../../messages'
import { useEnv } from '../env'
import { relativeTime, useMinuteTick, useStoreStatus } from '../hooks'
import { SMALL_BTN } from '../ui/classes'
import { ListingCard } from '../ui/ListingCard'

function FindCard({ find }: { find: LiveFind }): JSX.Element {
  const env = useEnv()
  return (
    <ListingCard
      game={find.game}
      name={find.name}
      typeLine={find.baseType}
      rarity={find.rarity}
      icon={find.art}
      price={find.price}
      mods={[find.matched]}
      corrupted={find.corrupted}
      removeLabel={t('live_remove')}
      onRemove={() => env.dropFinds(find.id)}
      footer={
        <>
          <span className="flex-1 min-w-0 truncate text-[11px] text-text-dim">
            {relativeTime(find.foundAt, env.now())}
          </span>
          <button type="button" className={`${SMALL_BTN} shrink-0`} onClick={() => env.showFind(find.id)}>
            {t('live_go')}
          </button>
        </>
      }
    />
  )
}

/** What the live searches in every tab found, newest first. */
export function LivePage(): JSX.Element {
  const env = useEnv()
  const { ready } = useStoreStatus(env.liveFinds)
  const finds = useStore(env.liveFinds, (s) => s.finds)
  useMinuteTick()

  if (finds.length === 0)
    return (
      <>
        {ready && (
          <Notice icon={<Lightning {...IP} size={32} />} title={t('live_empty_title')} body={t('live_empty_body')} />
        )}
      </>
    )
  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="settings-section-title">{t('live_heading')}</div>
        <InfoChip size="sm" color="var(--text-dim)">
          {String(finds.length)}
        </InfoChip>
        <button type="button" className={`${SMALL_BTN} text-text-dim ml-auto`} onClick={() => env.dropFinds(null)}>
          {t('live_clear')}
        </button>
      </div>
      <ul className="flex flex-col gap-3">
        {finds.map((f) => (
          <FindCard key={f.id} find={f} />
        ))}
      </ul>
    </div>
  )
}
