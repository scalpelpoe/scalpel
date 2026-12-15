import { useMemo } from 'react'
import type { PoeItem, PriceInfo } from '@shared/types'
import { isVendorExchangeItem } from '@shared/data/trade/bulk-exchange-eligibility'
import { faustusPortrait } from '../../shared/icons'
import { PriceChip } from '../../shared/PriceChip'
import { NinjaPriceChip } from '../../shared/NinjaPriceChip'
import { m } from '@shared/paraglide/messages.js'

/** Extra flavor appended to the Faustus subtitle. One is picked per item view */
const FAUSTUS_JOKES: Array<() => string> = [
  () => m.price_check_faustus_joke_1(),
  () => m.price_check_faustus_joke_2(),
  () => '',
  () => m.price_check_faustus_joke_3(),
  () => m.price_check_exchange_joke_ninja(),
  () => m.price_check_exchange_joke_fixers(),
  () => m.price_check_exchange_joke_map(),
  () => m.price_check_exchange_joke_sell(),
]

interface FaustusBannerProps {
  item: PoeItem
  priceInfo?: PriceInfo
  chaosPerDivine?: number
  divineGraph?: (number | null)[]
}

/** Navy-rounded card that surfaces when an item is better priced via Faustus' Currency
 *  Exchange than the web trade. */
export function FaustusBanner({
  item,
  priceInfo,
  chaosPerDivine,
  divineGraph,
}: FaustusBannerProps): JSX.Element | null {
  const joke = useMemo(
    () => FAUSTUS_JOKES[Math.floor(Math.random() * FAUSTUS_JOKES.length)](),
    [item.name, item.baseType],
  )

  if (!isVendorExchangeItem(1, item.itemClass, item.baseType, item.rarity)) return null

  return (
    <div className="relative flex items-stretch gap-3 my-2 rounded-lg overflow-visible bg-bg-card">
      <div className="relative shrink-0 w-[100px]">
        <img
          src={faustusPortrait}
          alt=""
          className="absolute bottom-0 left-2 w-[92px] pointer-events-none select-none"
        />
      </div>
      <div className="flex-1 py-3 flex flex-col justify-center">
        <div className="text-[11px] text-[#ffc83c] font-semibold">{m.price_check_banner_faustus_title()}</div>
        <div className="text-[10px] text-text-dim">
          {m.price_check_banner_exchange_subtitle()} {joke}
        </div>
      </div>
      {priceInfo && priceInfo.chaosValue > 0 && (
        <div className="flex flex-col gap-1 items-end shrink-0 self-center pr-3">
          <NinjaPriceChip
            baseType={item.baseType}
            priceInfo={priceInfo}
            chaosPerDivine={chaosPerDivine}
            divineGraph={divineGraph}
          />
          {item.stackSize > 1 && (
            <PriceChip
              chaosValue={priceInfo.chaosValue * item.stackSize}
              chaosPerDivine={chaosPerDivine}
              label={`${item.stackSize}x =`}
              size="sm"
            />
          )}
        </div>
      )}
    </div>
  )
}
