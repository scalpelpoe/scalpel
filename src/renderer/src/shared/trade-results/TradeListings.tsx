import { Down, Up } from '@icon-park/react'
import type { ModHighlight, TradeActionResult } from '@shared/types'
import type { Listing } from '../trade-types'
import { ExpandedListing } from './ExpandedListing'
import { TradeActionButton, type TradeActionStatus } from './TradeActionButton'
import type { ModSearch } from './listing-mods'
import { formatTimeAgo } from './constants'
import { isOwnListing, OwnListingPill } from './OwnListingPill'
import { RuneSocketOverlayPoe2 } from '../../components/sockets/RuneSocketOverlay.poe2'
import { SocketOverlayPoe1 } from '../../components/sockets/SocketOverlay.poe1'
import { usePoeVersion } from '../poe-version-context'
import type { ResultsView } from '../trade-settings'
import { scaledPx } from '../font-scale'
import { zebraRowBg } from '../utils'
import { CurrencyIcon } from '../CurrencyIcon'
import { HoverTooltip } from '../HoverTooltip'
import { type ChaosRates, priceTooltip } from './chaos-equivalent'
import { m } from '@shared/paraglide/messages.js'

export type { TradeActionStatus }

export function TradeListings({
  listings,
  modSearch,
  hideBondedMods,
  modHighlight,
  total,
  itemClass,
  itemName,
  itemRarity,
  expandedListing,
  setExpandedListing,
  priceChipMinWidth,
  loggedIn = false,
  ownAccount,
  actionStatus = {},
  setActionStatus = () => {},
  queryId,
  league,
  onLoadMore,
  loadingMore,
  resultsView = 'default',
  chaosRates,
  stale = false,
  loading = false,
  inline = false,
}: {
  listings: Listing[]
  modSearch?: ModSearch
  hideBondedMods?: boolean
  modHighlight?: ModHighlight
  total: number | null
  itemClass: string
  itemName: string
  itemRarity: string
  expandedListing: string | null
  setExpandedListing: (id: string | null) => void
  priceChipMinWidth: number
  /** Trade actions (Travel to Hideout / Whisper) render only when the caller wires
   *  these up. The regex tool deliberately omits them, so all three are optional. */
  loggedIn?: boolean
  /** The logged-in account as trade spells it ("Name#1234"). Its listings are marked and get no trade action. */
  ownAccount?: string
  actionStatus?: Record<string, TradeActionStatus>
  setActionStatus?: React.Dispatch<React.SetStateAction<Record<string, TradeActionStatus>>>
  queryId: string | null
  league: string
  onLoadMore?: () => void
  loadingMore?: boolean
  resultsView?: ResultsView
  /** PoE2 rates for the "≈ N chaos" part of each price tooltip; omitted, none. */
  chaosRates?: ChaosRates
  /** The search changed after these came back, so they no longer match it. */
  stale?: boolean
  /** A new search is running. These stay up until it lands, with their buttons off. */
  loading?: boolean
  /** Scroll with the parent, not in a box of its own. The match count pins below the parent's pinned rows. */
  inline?: boolean
}): JSX.Element {
  const poeVersion = usePoeVersion()
  const openAll = resultsView === 'open-all'
  const compact = resultsView === 'shrinkydink'
  const matchCount = total ?? listings.length
  return (
    <div
      aria-busy={loading}
      data-dock-results={inline || undefined}
      className={`flex flex-col mx-[-14px] mt-0 -mb-[10px] bg-black/20 ${inline ? 'grow shrink-0' : 'flex-1 min-h-0'}`}
    >
      <div
        role="status"
        className={`shrink-0 min-h-6 flex items-center justify-between gap-2 px-3 py-1 text-[11px] leading-tight overflow-hidden ${
          stale ? 'text-accent' : 'text-text-dim'
        } ${inline ? 'price-pinned sticky z-20 top-[calc(var(--dock-bar,0px)+var(--dock-search,0px)-2px)]' : 'relative'}`}
        // The rows scroll under it, so it needs the panel's colour behind the shade the list adds.
        style={inline ? { background: 'linear-gradient(rgba(0,0,0,0.2) 0 0), var(--bg-solid)' } : undefined}
      >
        <span className="min-w-0">{stale && m.trade_results_stale()}</span>
        <span className="shrink-0 tabular-nums">
          {matchCount === 1 ? m.trade_match_one({ count: matchCount }) : m.trade_match_many({ count: matchCount })}
        </span>
        {loading && <span aria-hidden="true" className="results-loading-line" />}
      </div>
      <div
        className={`flex-1 rounded-none transition-opacity duration-150 ${inline ? 'overflow-x-clip' : 'overflow-hidden min-h-0 overflow-y-auto'}`}
        style={{ opacity: loading ? 0.25 : 1 }}
      >
        {listings.map((l, i) => {
          const isExpanded = openAll || expandedListing === l.id
          const isOwn = isOwnListing(l.account, ownAccount)
          const rowBg = isOwn ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : zebraRowBg(i)
          return (
            <div key={l.id}>
              <div
                onClick={() => {
                  if (openAll) return
                  setExpandedListing(isExpanded ? null : l.id)
                }}
                className="flex items-center gap-2 px-[10px] py-[6px] text-xs relative transition-[background] duration-100"
                style={{
                  background: rowBg,
                  borderLeft: isExpanded ? '3px solid var(--accent)' : '3px solid transparent',
                  cursor: openAll ? 'default' : 'pointer',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = isOwn
                    ? 'color-mix(in srgb, var(--accent) 22%, transparent)'
                    : 'rgba(255,255,255,0.06)'
                  const chev = e.currentTarget.querySelector('.row-chevron') as HTMLElement
                  if (chev) chev.style.opacity = '0.5'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = rowBg
                  const chev = e.currentTarget.querySelector('.row-chevron') as HTMLElement
                  if (chev) chev.style.opacity = isExpanded ? '0.5' : '0'
                }}
              >
                {/* Item icon with sockets overlay (hidden in Shrinkydink mode) */}
                {!compact && l.icon && (
                  <div className="relative w-[42px] h-[44px] shrink-0">
                    <img
                      src={l.icon}
                      alt=""
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 object-contain pointer-events-none"
                      style={{
                        width: 72,
                        height: 72,
                        filter: 'blur(10px) saturate(2)',
                        opacity: 0.3,
                      }}
                    />
                    <img src={l.icon} alt="" className="relative w-[42px] h-[44px] object-contain" />
                    {/* Sockets overlay */}
                    {l.itemData?.sockets && l.itemData.sockets.length > 0 && (
                      <div
                        className="absolute left-0 right-0 bottom-0 flex flex-col items-center justify-center pointer-events-none"
                        style={{
                          top: l.itemData?.sockets && l.itemData.sockets.length >= 5 ? -5 : 0,
                        }}
                      >
                        {(() => {
                          const sockets = l.itemData!.sockets!
                          const sz = 12,
                            gap = 3

                          if (poeVersion === 2) {
                            return (
                              <RuneSocketOverlayPoe2
                                sockets={sockets}
                                hideBondedMods={hideBondedMods}
                                itemClass={itemClass}
                                itemName={itemName}
                                sz={sz}
                                gap={gap}
                              />
                            )
                          }

                          return (
                            <SocketOverlayPoe1
                              sockets={sockets}
                              itemClass={itemClass}
                              itemName={itemName}
                              sz={sz}
                              gap={gap}
                              linkPx={4}
                            />
                          )
                        })()}
                      </div>
                    )}
                  </div>
                )}

                {/* Price */}
                {l.price ? (
                  <HoverTooltip text={priceTooltip(l.price.amount, l.price.currency, chaosRates)} className="shrink-0">
                    <span
                      className="flex items-center justify-center gap-1 font-bold text-sm font-[inherit] bg-black/30 rounded-full px-[10px] py-[3px]"
                      style={{ minWidth: scaledPx(priceChipMinWidth) }}
                    >
                      {l.price.amount}
                      <CurrencyIcon name={l.price.currency} size={24} />
                    </span>
                  </HoverTooltip>
                ) : (
                  <span
                    className="flex items-center justify-center shrink-0 text-text-dim text-[11px] bg-black/30 rounded-full px-[10px] py-[3px]"
                    style={{ minWidth: scaledPx(priceChipMinWidth) }}
                  >
                    {m.trade_no_price()}
                  </span>
                )}

                {l.itemData?.memoryStrands != null && (
                  <span className="shrink-0 rounded-full bg-black/30 px-[8px] py-[2px] text-[10px] font-semibold text-[#00e0be]">
                    {l.itemData.memoryStrands}
                    {compact ? '' : m.trade_strands_suffix()}
                  </span>
                )}

                {/* Seller + time: stacked by default, inline in Shrinkydink to save
                    vertical space. On a warrant the kit takes the flexible slot, so
                    this one shrinks to fit and truncates. */}
                {(() => {
                  const kit = l.itemData?.mercenarySkills
                  const hasKit = !!kit && kit.length > 0
                  const action = loggedIn ? actionStatus[l.id] : undefined
                  const failure = action?.status === 'failed' ? action.message : undefined
                  return (
                    <>
                      <div
                        className={`min-w-0 flex ${
                          hasKit ? `shrink-0 ${failure ? 'max-w-[150px]' : 'max-w-[96px]'}` : 'flex-1'
                        } ${compact ? 'items-center gap-2' : 'flex-col'}`}
                      >
                        <span className="flex items-center gap-1 min-w-0">
                          <span
                            className="text-[10px] truncate"
                            style={{ color: l.online ? 'var(--accent)' : 'var(--text-dim)' }}
                          >
                            {l.account}
                          </span>
                          {isOwn && <OwnListingPill />}
                        </span>
                        {failure ? (
                          <span role="status" className="text-[11px] leading-tight text-danger break-words min-w-0">
                            {failure}
                          </span>
                        ) : (
                          l.indexed && (
                            <span className="text-[9px] text-text-dim whitespace-nowrap">
                              {formatTimeAgo(l.indexed)}
                            </span>
                          )
                        )}
                      </div>

                      {/* Mercenary Warrant kit at a glance: the skill icons are what
                          you scan a warrant list by, so they get the row's flexible
                          space. Supports live in the tooltip (and in full under the
                          expanded row). */}
                      {hasKit && (
                        <div className="flex-1 min-w-0 flex items-center gap-[2px] overflow-hidden">
                          {kit.map((skill, si) => (
                            <HoverTooltip
                              key={si}
                              className="shrink-0"
                              text={[
                                skill.name,
                                ...skill.supports.map((s) => `  ${s.name}${s.tier != null ? ` (T${s.tier})` : ''}`),
                              ].join('\n')}
                            >
                              {skill.icon ? (
                                <img
                                  src={skill.icon}
                                  alt={skill.name}
                                  loading="lazy"
                                  className="w-[18px] h-[18px] object-contain"
                                />
                              ) : (
                                <span className="text-[10px] text-text-dim">{skill.name}</span>
                              )}
                            </HoverTooltip>
                          ))}
                        </div>
                      )}
                    </>
                  )
                })()}

                {/* Trade actions - only show when logged in, and never against your own listing */}
                {loggedIn &&
                  !isOwn &&
                  (() => {
                    const action = actionStatus[l.id]
                    const tooltip =
                      action?.status === 'failed'
                        ? undefined
                        : action?.status === 'in-demand'
                          ? m.trade_in_demand_title()
                          : l.instantBuyout
                            ? m.trade_visit_hideout_title()
                            : m.trade_send_whisper_title()
                    return (
                      <TradeActionButton
                        action={action}
                        instant={!!l.instantBuyout}
                        disabled={loading}
                        title={tooltip}
                        onClick={async (e) => {
                          e.stopPropagation()
                          if (action?.status === 'pending' || !queryId) return
                          setActionStatus((prev) => ({ ...prev, [l.id]: { status: 'pending' } }))
                          let result: TradeActionResult
                          try {
                            result = l.instantBuyout
                              ? await window.api.visitHideout(queryId, l.id, league)
                              : await window.api.whisperSeller(queryId, l.id, league)
                          } catch {
                            result = { status: 'failed', message: m.trade_request_failed_fallback() }
                          }
                          setActionStatus((prev) => ({ ...prev, [l.id]: result }))
                        }}
                      />
                    )
                  })()}

                {/* Expand/collapse chevron (hidden when Open All forces everything expanded) */}
                <span
                  className="absolute bottom-0 left-1/2 -translate-x-1/2 text-text-dim pointer-events-none flex transition-opacity duration-150 row-chevron"
                  style={{
                    opacity: openAll ? 0 : isExpanded ? 0.5 : 0,
                  }}
                >
                  {isExpanded ? (
                    <Up size={12} theme="two-tone" fill={['currentColor', 'rgba(255,255,255,0.2)']} />
                  ) : (
                    <Down size={12} theme="two-tone" fill={['currentColor', 'rgba(255,255,255,0.2)']} />
                  )}
                </span>
              </div>

              {/* Expanded item details (also shown for every row in Open All mode) */}
              {isExpanded && l.itemData && (
                <ExpandedListing
                  listing={l}
                  modSearch={modSearch}
                  hideBondedMods={hideBondedMods}
                  modHighlight={modHighlight}
                  itemClass={itemClass}
                  itemName={itemName}
                  itemRarity={itemRarity}
                />
              )}
            </div>
          )
        })}
        {total != null &&
          total > listings.length &&
          (onLoadMore ? (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="flex w-full min-h-6 items-center justify-center rounded-none border-none px-3 py-1 text-[11px] font-semibold tabular-nums bg-white/[0.06] text-text enabled:hover:bg-white/[0.12] disabled:opacity-50 disabled:cursor-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
              {loadingMore ? m.trade_loading() : m.trade_load_more_count({ shown: listings.length, total })}
            </button>
          ) : (
            <div className="px-3 py-1 text-[11px] text-text-dim text-center">
              {m.trade_showing_results({ shown: listings.length, total })}
            </div>
          ))}
      </div>
    </div>
  )
}
