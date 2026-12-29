import { Pin } from '@icon-park/react'
import { RemoveButton } from '@renderer/components/RemoveButton'
import { Notice } from '@renderer/overlay/Notice'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import { MOD_COLORS } from '@renderer/shared/trade-results/mod-colors'
import { ModLine } from '@renderer/shared/trade-results/ModLine'
import { RARITY_COLORS } from '@shared/rarity-colors'
import { useState } from 'react'
import { useStore } from 'zustand'
import type { ListingMod } from '../../listings/types'
import { t } from '../../messages'
import { PINS_CAP, type PinnedItem } from '../../pins/store'
import { listingExternalLinks } from '../../site/external-links'
import { useEnv } from '../env'
import { currencyIconUrl } from '../folder-icons'
import { attempt, relativeTime, useMinuteTick, useStoreStatus } from '../hooks'
import { Banner } from '../ui/Banner'
import { LINK_BTN_PLAIN, SMALL_BTN } from '../ui/classes'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { SearchIcon } from '../ui/SearchIcon'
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
  MOD_GROUPS.map((kinds) => kinds.flatMap((k) => p.listing.item.mods.filter((m) => m.kind === k))).filter(
    (g) => g.length > 0,
  )

/** The listing's own art. A pin saved before we kept that gets the art of its base type. */
function PinArt({ pin, title }: { pin: PinnedItem; title: string }): JSX.Element {
  const [failed, setFailed] = useState(false)
  const { icon } = pin.listing
  if (!icon || failed) return <SearchIcon search={{ game: pin.game, title, slug: '', query: null }} size={40} />
  return (
    <img
      src={icon}
      alt=""
      draggable={false}
      loading="lazy"
      onError={() => setFailed(true)}
      className="shrink-0 w-10 h-10 object-contain"
    />
  )
}

/** The price pill of Scalpel's trade results; a currency we ship no art for is spelled out. */
function PricePill({ pin }: { pin: PinnedItem }): JSX.Element {
  const { price } = pin.listing
  if (!price)
    return (
      <span className="shrink-0 text-text-dim text-[11px] bg-black/30 rounded-full px-[10px] py-[3px]">
        {t('pinned_no_price')}
      </span>
    )
  const icon = currencyIconUrl(pin.game, price.currency)
  return (
    <span
      className="shrink-0 flex items-center gap-1 font-bold text-sm bg-black/30 rounded-full px-[10px] py-[3px]"
      title={`${price.amount} ${price.currency}`}
    >
      {price.amount}
      {icon ? (
        <img src={icon} alt={price.currency} className="w-[18px] h-[18px] object-contain" />
      ) : (
        <span className="text-[10px] font-normal text-text-dim">{price.currency}</span>
      )}
    </span>
  )
}

function PinCard({ pin, writable }: { pin: PinnedItem; writable: boolean }): JSX.Element {
  const env = useEnv()
  const { item } = pin.listing
  const title = item.name || item.typeLine
  const sub = item.name ? item.typeLine : ''
  const rarity = item.rarity && Object.hasOwn(RARITY_COLORS, item.rarity) ? RARITY_COLORS[item.rarity] : undefined
  const groups = modGroups(pin)
  const extLinks = listingExternalLinks(item, pin.game)
  const target = pin.searchSlug
    ? { game: pin.game, type: 'search' as const, slug: pin.searchSlug, query: null, league: pin.league ?? null }
    : null
  return (
    <li className="flex flex-col gap-[7px] rounded bg-black/20 p-2">
      <div className="flex items-start gap-2">
        <PinArt pin={pin} title={`${item.name} ${item.typeLine}`.trim()} />
        <div className="flex-1 min-w-0">
          <div
            className="truncate text-sm font-semibold leading-tight text-text"
            style={{ color: rarity }}
            title={title}
          >
            {title}
          </div>
          {sub && (
            <div className="truncate text-[11px] leading-tight text-text-dim" title={sub}>
              {sub}
            </div>
          )}
        </div>
        <PricePill pin={pin} />
        <RemoveButton
          label={t('pinned_unpin')}
          disabled={!writable}
          onClick={() => attempt(() => env.pins.getState().unpin(pin.listingId))}
        />
      </div>
      {(groups.length > 0 || item.corrupted) && (
        <div className="flex flex-col gap-1 break-words leading-snug">
          {groups.map((mods, g) => (
            // The groups never change on a pinned listing, so the index is a stable key. Same for the mods.
            <div key={g} className={g > 0 ? 'pt-1 border-t border-white/[0.06]' : undefined}>
              {mods.map((m, i) => (
                <ModLine
                  key={i}
                  text={m.text}
                  color={MOD_COLORS[m.kind] ?? MOD_COLORS.explicit}
                  tierInfo={m.tier ? { tier: m.tier, name: m.affixName ?? '', ranges: '' } : undefined}
                />
              ))}
            </div>
          ))}
          {item.corrupted && (
            <div className="text-[10px] font-semibold text-center text-danger">{t('pinned_corrupted')}</div>
          )}
        </div>
      )}
      {/* The footer band of the live-search notification, out to the card's edges. Its border counts as padding. */}
      <div className="-mx-2 -mb-2 px-2 pt-[7px] pb-2 flex flex-wrap items-center gap-1.5 bg-bg-card border-t border-border rounded-b">
        <span className="flex-1 min-w-0 truncate text-[10px] text-text-dim">
          {relativeTime(pin.pinnedAt, env.now())}
        </span>
        {extLinks.map((link) => (
          <a
            key={link.target}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            title={link.title}
            className={`${LINK_BTN_PLAIN} shrink-0 px-1.5 py-0.5 text-[10px]`}
          >
            {link.label}
          </a>
        ))}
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
      </div>
    </li>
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
        <div className="flex items-center gap-1.5">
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
        <ul className="flex flex-col gap-1.5">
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
