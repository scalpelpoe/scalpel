import type { BulkListing } from './types'
import { zebraRowBg } from '../../shared/utils'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { formatPriceTooltip } from '../../shared/currency-short-labels'
import { HoverTooltip } from '../../shared/HoverTooltip'
import { m } from '@shared/paraglide/messages.js'

export function BulkListings({
  bulkListings,
  total,
}: {
  bulkListings: BulkListing[]
  total: number | null
}): JSX.Element {
  return (
    <div
      className="bg-black/20 overflow-hidden flex-1 min-h-0 overflow-y-auto rounded-none"
      style={{ margin: '0 -14px -10px -14px' }}
    >
      {bulkListings.map((l, i) => {
        const ratioText = l.ratio < 1 ? l.ratio.toFixed(3) : l.ratio.toFixed(1)
        return (
          <div key={l.id} className="flex items-center gap-2 px-3 py-2 text-xs" style={{ background: zebraRowBg(i) }}>
            {/* Ratio */}
            <HoverTooltip text={formatPriceTooltip(ratioText, l.pay.currency)} className="shrink-0">
              <span className="flex items-center justify-center gap-1 font-bold text-sm bg-black/30 rounded-full px-[10px] py-[3px]">
                {ratioText}
                <CurrencyIcon name={l.pay.currency} className="w-[18px] h-[18px]" />
              </span>
            </HoverTooltip>

            {/* Stock */}
            <span className="text-[10px] text-text-dim shrink-0">
              {m.price_check_bulk_in_stock({ stock: l.stock })}
            </span>

            {/* Seller */}
            <div className="flex-1 overflow-hidden">
              <div className="text-[11px] text-text truncate">{l.account}</div>
            </div>

            {/* Whisper button */}
            {l.whisper && (
              <button
                onClick={async (e) => {
                  e.stopPropagation()
                  try {
                    await navigator.clipboard.writeText(l.whisper!)
                    const btn = e.currentTarget
                    const resetLabel = m.price_check_whisper()
                    btn.textContent = m.price_check_copied()
                    setTimeout(() => {
                      btn.textContent = resetLabel
                    }, 1500)
                  } catch {}
                }}
                className="px-2 py-[3px] text-[10px] font-semibold bg-white/[0.06] text-text-dim border-none rounded-[3px] cursor-pointer shrink-0 whitespace-nowrap"
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.12)'
                  e.currentTarget.style.color = 'var(--text)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.06)'
                  e.currentTarget.style.color = 'var(--text-dim)'
                }}
              >
                {m.price_check_whisper()}
              </button>
            )}
          </div>
        )
      })}
      {total != null && total > bulkListings.length && (
        <div className="px-[10px] py-1 text-[9px] text-text-dim text-center">
          {m.price_check_bulk_showing({ shown: bulkListings.length, total })}
        </div>
      )}
    </div>
  )
}
