import { Right, Shop } from '@icon-park/react'
import { Notice } from '@renderer/overlay/Notice'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import { RARITY_COLORS } from '@shared/rarity-colors'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import type { Rates } from '../../background/prices'
import { groupSellers, type Seller, type SellerSort } from '../../listings/sellers'
import type { Listing } from '../../listings/types'
import { t } from '../../messages'
import type { Game, TradeLocation } from '../../site/location'
import { type SidebarEnv, useEnv } from '../env'
import { attempt, usePage, useStoreStatus } from '../hooks'
import { Banner } from '../ui/Banner'
import { SMALL_BTN } from '../ui/classes'
import { PricePill } from '../ui/ListingCard'

/** A seller with more listings than this starts folded to it. */
const FOLD_AT = 5

const SORTS = [
  ['count', 'sellers_sort_count'],
  ['total', 'sellers_sort_total'],
] as const satisfies ReadonlyArray<readonly [SellerSort, string]>

/** A converted price is never exact, so it gets no more digits than it needs. */
const rounded = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 100) / 100)

/** Whether the search asks the site for one listing per seller. */
export function collapsesSellers(query: unknown): boolean {
  const group = (
    query as {
      filters?: { trade_filters?: { disabled?: unknown; filters?: { collapse?: { option?: unknown } } } }
    } | null
  )?.filters?.trade_filters
  return group?.disabled !== true && group?.filters?.collapse?.option === 'true'
}

/** Off means no poe.ninja traffic, so then there are no rates here either. Each new search asks again, like the listings do. */
function useRates(env: SidebarEnv, location: TradeLocation | null, query: unknown): Rates | null {
  const on = useStore(env.settings, (s) => s.ready && s.settings.enhancers.equivalentPricing)
  const [rates, setRates] = useState<Rates | null>(null)
  const game = location?.game
  const league = location?.league
  // `query` is not read: a new search is what retries after a failure.
  useEffect(() => {
    if (!on || !game || !league) return
    let current = true
    void env.getRates(game, league).then((r) => {
      if (current && r) setRates(r)
    })
    return () => {
      current = false
    }
  }, [env, on, game, league, query])
  return on && rates?.game === game && rates?.league === league ? rates : null
}

function ListingRow({ game, listing }: { game: Game; listing: Listing }): JSX.Element {
  const env = useEnv()
  const { name, typeLine, rarity, mods } = listing.item
  const title = name || typeLine
  const color = rarity && Object.hasOwn(RARITY_COLORS, rarity) ? RARITY_COLORS[rarity] : undefined
  return (
    <li>
      <button
        type="button"
        className="btn-ghost w-full flex items-center gap-2 pl-2 pr-1 py-1 text-left font-normal rounded hover:bg-bg-hover"
        aria-label={t('sellers_go', { name: title })}
        title={mods.map((m) => m.text).join('\n')}
        onClick={() => env.showListing(listing.id)}
      >
        <span className="flex-1 min-w-0 truncate text-xs text-text-dim">
          <span className="text-text" style={{ color }}>
            {title}
          </span>
          {name && ` ${typeLine}`}
        </span>
        <PricePill game={game} price={listing.price} />
        <Right {...IP} size={12} className="shrink-0 text-text-dim" />
      </button>
    </li>
  )
}

function SellerCard({ game, seller }: { game: Game; seller: Seller }): JSX.Element {
  const [open, setOpen] = useState(false)
  const { account, listings, total } = seller
  const [name, tag] = account.split('#')
  const hidden = listings.length - FOLD_AT
  const shown = open ? listings : listings.slice(0, FOLD_AT)
  return (
    <li className="flex flex-col rounded bg-black/20 shadow-[0_1px_4px_rgba(0,0,0,0.25)]">
      <div className="flex items-center gap-2 px-2 pt-2 pb-1">
        <span className="min-w-0 truncate text-sm font-semibold text-text" title={account}>
          {name}
          {tag && <span className="font-normal text-text-dim">#{tag}</span>}
        </span>
        <InfoChip size="sm" color="var(--text-dim)">
          {String(listings.length)}
        </InfoChip>
      </div>
      <ul className="flex flex-col">
        {shown.map((l) => (
          <ListingRow key={l.id} game={game} listing={l} />
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          className={`${SMALL_BTN} self-start ml-2 my-1 text-text-dim`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t('sellers_less') : t('sellers_more', { count: hidden })}
        </button>
      )}
      {total.amounts.length > 0 && (
        <div className="mt-1 pl-2 pr-6 py-[7px] flex flex-col gap-1 bg-bg-card border-t border-border rounded-b">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex-1 text-xs text-text-dim">{t('sellers_total')}</span>
            {total.approx && <span className="text-[11px] text-text-dim">{t('sellers_total_about')}</span>}
            {total.amounts.map((a) => (
              <PricePill key={a.currency} game={game} price={total.approx ? { ...a, amount: rounded(a.amount) } : a} />
            ))}
          </div>
          {total.unpriced > 0 && (
            <p className="text-[11px] text-text-dim">{t('sellers_unpriced', { count: total.unpriced })}</p>
          )}
        </div>
      )}
    </li>
  )
}

/** Sellers with more than one of the listings the site loaded for this search, to buy several in one trip. */
export function SellersPage(): JSX.Element {
  const env = useEnv()
  const { location, query, game } = usePage(env)
  const loaded = useSyncExternalStore(
    (cb) => env.listings.onChange(cb),
    () => env.listings.loaded(),
  )
  const sort = useStore(env.settings, (s) => s.settings.sellerSort)
  const { writable } = useStoreStatus(env.settings)
  const rates = useRates(env, location, query)

  // The listings of the last search stay in the store when the user leaves it.
  const listings = location?.type === 'search' && location.slug ? loaded : []
  const sellers = groupSellers(listings, rates, game, sort)
  const collapsed = listings.length > 0 && collapsesSellers(query)

  if (sellers.length === 0 && !collapsed)
    return (
      <Notice
        icon={<Shop {...IP} size={32} />}
        title={t(listings.length > 0 ? 'sellers_none_title' : 'sellers_empty_title')}
        body={listings.length > 0 ? t('sellers_loaded', { count: listings.length }) : t('sellers_empty_body')}
      />
    )
  return (
    <div className="flex flex-col gap-[8px]">
      {collapsed && <Banner tone="warn">{t('sellers_collapsed')}</Banner>}
      {sellers.length > 0 && (
        <>
          <div role="radiogroup" aria-label={t('sellers_sort_label')} className="flex flex-wrap items-center gap-1.5">
            {SORTS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={sort === id}
                disabled={!writable}
                className={`${SMALL_BTN} ${sort === id ? 'bg-accent text-bg-solid' : 'text-text-dim'}`}
                onClick={() => attempt(() => env.settings.getState().update({ sellerSort: id }))}
              >
                {t(label)}
              </button>
            ))}
          </div>
          {!collapsed && <p className="text-[11px] text-text-dim">{t('sellers_loaded', { count: listings.length })}</p>}
          <ul className="flex flex-col gap-3">
            {sellers.map((s) => (
              <SellerCard key={s.account} game={game} seller={s} />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
