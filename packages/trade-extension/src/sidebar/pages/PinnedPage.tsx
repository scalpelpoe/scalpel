import { Pin } from '@icon-park/react'
import { Notice } from '@renderer/overlay/Notice'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import { useState } from 'react'
import { useStore } from 'zustand'
import type { ListingMod } from '../../listings/types'
import { t } from '../../messages'
import { PINS_CAP, type PinnedItem } from '../../pins/store'
import { useEnv } from '../env'
import { attempt, relativeTime, useMinuteTick, useStoreStatus } from '../hooks'
import { Banner } from '../ui/Banner'
import { LINK_BTN_PLAIN, SMALL_BTN } from '../ui/classes'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { ListingCard } from '../ui/ListingCard'
import { StoreBanners } from '../ui/StoreBanners'

/** Warn from here to the cap. */
const NEAR_CAP = PINS_CAP - 20
/** The order the game lists mods in. Pseudo totals are the site's, not the item's, so they are left out. */
const MOD_GROUPS: ReadonlyArray<ReadonlyArray<ListingMod['kind']>> = [
  ['enchant'],
  ['rune'],
  ['implicit'],
  ['fractured', 'explicit', 'desecrated', 'crafted'],
]
const modGroups = (p: PinnedItem) =>
  MOD_GROUPS.map((kinds) => kinds.flatMap((k) => p.listing.item.mods.filter((m) => m.kind === k)))

function PinCard({ pin, writable }: { pin: PinnedItem; writable: boolean }): JSX.Element {
  const env = useEnv()
  const { item, icon, price } = pin.listing
  const target = pin.searchSlug
    ? { game: pin.game, type: 'search' as const, slug: pin.searchSlug, query: null, league: pin.league ?? null }
    : null
  return (
    <ListingCard
      game={pin.game}
      name={item.name}
      typeLine={item.typeLine}
      rarity={item.rarity}
      icon={icon}
      price={price}
      mods={modGroups(pin)}
      corrupted={item.corrupted}
      removeLabel={t('pinned_unpin')}
      removeDisabled={!writable}
      onRemove={() => attempt(() => env.pins.getState().unpin(pin.listingId))}
      footer={
        <>
          <span className="flex-1 min-w-0 truncate text-[11px] text-text-dim">
            {relativeTime(pin.pinnedAt, env.now())}
          </span>
          {target && (
            <a
              href={env.hrefFor(target)}
              onClick={(ev) => {
                if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
                ev.preventDefault()
                env.open(target)
              }}
              className={`${LINK_BTN_PLAIN} shrink-0 px-2 py-1`}
            >
              {t('pinned_open_search')}
            </a>
          )}
        </>
      }
    />
  )
}

/** Listings pinned from the results, newest first. */
export function PinnedPage(): JSX.Element {
  const env = useEnv()
  const status = useStoreStatus(env.pins)
  const pins = useStore(env.pins, (s) => s.pins)
  useMinuteTick()
  const [confirming, setConfirming] = useState(false)
  const newestFirst = [...pins].reverse()

  return (
    <div className="flex flex-col gap-[8px]">
      <StoreBanners status={status} />
      {status.ready && pins.length === 0 && (
        <Notice icon={<Pin {...IP} size={32} />} title={t('pinned_empty_title')} body={t('pinned_empty_body')} />
      )}
      {pins.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="settings-section-title">{t('pinned_heading')}</div>
          <InfoChip size="sm" color="var(--text-dim)">
            {t('pinned_count', { count: pins.length, cap: PINS_CAP })}
          </InfoChip>
          <button
            type="button"
            className={`${SMALL_BTN} text-text-dim ml-auto`}
            disabled={!status.writable}
            onClick={() => setConfirming(true)}
          >
            {t('pinned_clear')}
          </button>
        </div>
      )}
      {pins.length >= NEAR_CAP && <Banner tone="warn">{t('pinned_cap_warning', { cap: PINS_CAP })}</Banner>}
      {pins.length > 0 && (
        <ul className="flex flex-col gap-3">
          {newestFirst.map((p) => (
            <PinCard key={p.listingId} pin={p} writable={status.writable} />
          ))}
        </ul>
      )}
      {confirming && (
        <ConfirmDialog
          message={t('pinned_clear_confirm', { count: pins.length })}
          confirmLabel={t('pinned_clear')}
          onConfirm={() => attempt(() => env.pins.getState().clear())}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
