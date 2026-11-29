// The Div Card Explorer is PoE1-only (features.divCards), so the PoE1 icon
// sheet is read directly, as dust-explorer does for its Mirror icon.
import itemIcons from '@scalpel/item-data/poe1.json'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { HoverTooltip } from '../../shared/HoverTooltip'
import { formatDivCardPrice } from './utils'

const SCRYING_ORB_ICON = (itemIcons as Record<string, string>)['Scrying Orb']

interface ScryingOrbPriceChipProps {
  area: string
  /** poe.ninja chaos price for this area's Scrying Orb; absent when unpriced. */
  chaosValue: number | undefined
  divineRate: number
}

/** poe.ninja's price for a map area's Scrying Orb, pinned to the bottom-right
 *  corner of its Div Card Explorer row, where the card chips rarely reach.
 *  Absolutely positioned so it takes no width from the card chips. It is
 *  ninja's aggregate, not a live listing; the expanded
 *  panel's ScryingOrbButton still runs the live trade search. Renders nothing
 *  for an unpriced area. */
export function ScryingOrbPriceChip({ area, chaosValue, divineRate }: ScryingOrbPriceChipProps): JSX.Element | null {
  if (chaosValue == null || chaosValue <= 0) return null
  const { text, currencyKey } = formatDivCardPrice(chaosValue, divineRate)
  return (
    // flex, not block: a block wrapper around the inline-flex tooltip span
    // reserves line descender space below the pill.
    <div className="absolute bottom-0 right-0 z-[2] flex">
      <HoverTooltip text={`Scrying Orb (${area}) on poe.ninja`}>
        <span className="text-xs font-bold font-mono text-text inline-flex items-center gap-1 bg-black/40 rounded-tl-lg py-[3px] pl-1 pr-[6px] leading-none">
          <img src={SCRYING_ORB_ICON} alt="Scrying Orb" className="w-4 h-4 object-contain" />
          {text}
          <CurrencyIcon name={currencyKey} className="w-[14px] h-[14px]" />
        </span>
      </HoverTooltip>
    </div>
  )
}
