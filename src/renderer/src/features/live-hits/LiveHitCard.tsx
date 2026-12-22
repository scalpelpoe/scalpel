import { CloseSmall } from '@icon-park/react'
import { useRef, useState } from 'react'
import type { LiveHit } from '@shared/contracts/trade-link'
import { m } from '@shared/paraglide/messages.js'
import { RARITY_COLORS } from '@shared/rarity-colors'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { PoeVersionProvider } from '../../shared/poe-version-context'
import { MOD_COLORS } from '../../shared/trade-results/mod-colors'
import { ModLine } from '../../shared/trade-results/ModLine'
import { TradeActionButton, type TradeActionStatus } from '../../shared/trade-results/TradeActionButton'
import { logInToTrade } from './log-in'
import { useLiveAction } from './use-live-action'

/** Matched lines on one card. A search with many stats would make it too tall for the game screen. */
const MAX_LINES = 6

/** One new live-search result. All its text comes from a web page, so it must only ever render as text. */
export function LiveHitCard({
  hit,
  onAct,
  onOpen,
  onDismiss,
}: {
  hit: LiveHit
  /** The action or the login started ('pending') or ended (its outcome, null for the login). */
  onAct: (status: TradeActionStatus | null) => void
  /** Resolves to false when the search couldn't be opened. */
  onOpen: () => Promise<boolean>
  onDismiss?: () => void
}): JSX.Element {
  const { status, act } = useLiveAction(hit.key)
  const [loggingIn, setLoggingIn] = useState(false)
  const busy = useRef(false)
  const [artFailed, setArtFailed] = useState(false)
  const [openFailed, setOpenFailed] = useState(false)
  const opening = useRef(false)

  const onAction = async (): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setOpenFailed(false)
    onAct({ status: 'pending' })
    let outcome: TradeActionStatus | null = null
    if (hit.loggedIn) outcome = await act()
    else {
      setLoggingIn(true)
      await logInToTrade()
      setLoggingIn(false)
    }
    busy.current = false
    onAct(outcome)
  }

  const onOpenClick = async (e: React.MouseEvent): Promise<void> => {
    // The second half of a double click can come after the browser has already answered.
    if (opening.current || e.detail > 1) return
    opening.current = true
    setOpenFailed(false)
    const opened = await onOpen().catch(() => false)
    opening.current = false
    setOpenFailed(!opened)
  }

  const failure = openFailed ? m.live_hit_open_failed() : status?.status === 'failed' ? status.message : null

  return (
    // The background of Scalpel's own panel. Two side by side in the list are as tall as the taller one.
    <div className="relative h-full flex flex-col rounded bg-bg gap-[7px] p-2">
      <div className="flex items-start gap-2">
        {hit.art && (
          // The box stays when the art fails to load, so the card keeps its height.
          <div className="shrink-0 w-10 h-10">
            {!artFailed && (
              <img
                src={hit.art}
                alt=""
                draggable={false}
                onError={() => setArtFailed(true)}
                className="block w-full h-full object-contain"
              />
            )}
          </div>
        )}
        <div className="flex-1 min-w-0">
          {/* Floated, so the lines below it get the card's whole width. */}
          <div className="float-right flex items-start gap-2 ml-2">
            {hit.price ? (
              <span className="flex items-center gap-1 shrink-0 text-sm font-bold bg-black/30 rounded-full px-[10px] py-[3px]">
                {hit.price.amount}
                {/* The hit's own game, which may not be the one Scalpel is on now. */}
                <PoeVersionProvider version={hit.game === 'poe2' ? 2 : 1}>
                  <CurrencyIcon name={hit.price.currency} className="w-[18px] h-[18px]" />
                </PoeVersionProvider>
              </span>
            ) : (
              <span className="shrink-0 text-text-dim text-[11px] bg-black/30 rounded-full px-[10px] py-[3px]">
                {m.trade_no_price()}
              </span>
            )}
            {onDismiss && (
              <button
                onClick={onDismiss}
                aria-label={m.live_hit_dismiss()}
                className="btn-ghost text-text-dim hover:text-text shrink-0 w-6 h-6 p-0 flex items-center justify-center"
                style={{ lineHeight: 0 }}
              >
                <CloseSmall size={14} theme="outline" fill="currentColor" />
              </button>
            )}
          </div>
          <div
            className="truncate text-sm font-semibold leading-tight"
            style={{ color: RARITY_COLORS[hit.rarity] ?? '#c8c8c8' }}
          >
            {hit.name || hit.baseType}
          </div>
          {/* This is where it says why something failed, over the lines: the card keeps its height, so no
              button moves under the pointer. It starts below the price, and the least height is two lines of it. */}
          <div className="relative min-h-[36px]">
            <div className={failure === null ? undefined : 'invisible'}>
              {hit.name && <div className="truncate text-[11px] leading-tight text-text-dim">{hit.baseType}</div>}
              {hit.matched.length > 0 && (
                // ModLine centers its text for the item tooltip. Beside the art it reads better from the left.
                <div className="mt-[2px] break-words leading-snug [&>div]:text-left">
                  {hit.matched.slice(0, MAX_LINES).map((line, i) => (
                    <ModLine key={i} text={line.text} color={MOD_COLORS[line.kind] ?? MOD_COLORS.explicit} />
                  ))}
                  {hit.matched.length > MAX_LINES && (
                    <div className="text-[10px] text-text-dim">
                      {m.live_hit_more({ count: hit.matched.length - MAX_LINES })}
                    </div>
                  )}
                </div>
              )}
            </div>
            {failure !== null && (
              <div className="absolute inset-x-0 top-[10px] break-words line-clamp-2 text-[10px] leading-[13px] text-text pointer-events-none">
                {failure}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Every size here is fixed, so nothing the card says later can change its height or move a button. */}
      {/* The band the item header of the price checker has, out to the card's edges. Its border counts as padding. */}
      <div className="mt-auto -mx-2 -mb-2 px-2 pt-[7px] pb-2 flex items-center gap-2 bg-bg-card border-t border-border rounded-b">
        <button
          onClick={(e) => void onOpenClick(e)}
          className="py-1 text-[11px] px-2 font-semibold rounded-[3px] shrink-0 whitespace-nowrap btn-ghost text-text-dim"
        >
          {m.live_hit_open()}
        </button>
        <TradeActionButton
          action={loggingIn ? { status: 'pending' } : hit.loggedIn ? status : undefined}
          instant={hit.instant}
          label={hit.loggedIn && !loggingIn ? undefined : m.live_hit_login()}
          title={failure ?? undefined}
          // It fills the line, whatever its label, so a second click can't land on Open in trade.
          className="py-1 text-[11px] px-1 truncate flex-1 basis-0"
          primary
          onClick={() => void onAction()}
        />
      </div>
    </div>
  )
}
