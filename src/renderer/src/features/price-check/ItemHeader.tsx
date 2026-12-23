import type { PriceInfo } from '@shared/types'
import { getGameFeatures } from '@shared/game-features'
import { usePoeVersion } from '../../shared/poe-version-context'
import { IconGlow } from '../../shared/IconGlow'
import { PriceChip } from '../../shared/PriceChip'
import { InfoChip } from '../../shared/InfoChip'
import { ExternalLinkButton } from '../../shared/ExternalLinkButton'
import { NinjaPriceChip } from '../../shared/NinjaPriceChip'
import dustIcon from '../../assets/currency/thaumaturgic-dust.png'
import { ExchangeRateChip, type ExchangeRate } from './ExchangeRateChip'
import { m } from '@shared/paraglide/messages.js'

export function ItemHeader({
  heroIcon,
  heroName,
  baseType,
  color,
  isDivCard,
  priceInfo,
  chaosPerDivine,
  poe2ChaosPerDivine,
  divineGraph,
  stackSize,
  maxStackSize,
  dustInfo,
  areaLevel,
  heistJobs,
  craftUrl,
  onOpenWiki,
  onOpenPoeDb,
  onOpenNinja,
}: {
  heroIcon: string | null
  heroName: string
  baseType: string
  color: string
  isDivCard: boolean
  priceInfo?: PriceInfo
  chaosPerDivine?: number
  poe2ChaosPerDivine?: number
  divineGraph?: (number | null)[]
  stackSize?: number
  maxStackSize?: number
  dustInfo?: { value: number; upTo?: boolean } | null
  areaLevel?: number
  heistJobs?: Array<{ skill: string; level: number }>
  craftUrl?: string
  onOpenWiki?: () => void
  onOpenPoeDb?: () => void
  onOpenNinja?: () => void
}): JSX.Element {
  const version = usePoeVersion()
  const features = getGameFeatures(version)
  const showDust = features.dustExplorer && dustInfo

  // Measuring-stick currencies get cross-denomination treatment - see
  // NinjaPriceChip (backed by pair-currency.ts).
  const showPrice = priceInfo != null && priceInfo.chaosValue > 0

  const rates: ExchangeRate[] = []
  if (chaosPerDivine != null && chaosPerDivine > 0) {
    rates.push({ currency: version === 2 ? 'exalted' : 'chaos', perDivine: chaosPerDivine })
  }
  if (version === 2 && poe2ChaosPerDivine != null && poe2ChaosPerDivine > 0) {
    rates.push({ currency: 'chaos', perDivine: poe2ChaosPerDivine })
  }

  return (
    <div className="bg-bg-card border-b border-border px-[14px] py-[10px] flex flex-wrap gap-[10px] items-center shrink-0">
      {heroIcon && (
        <IconGlow
          src={heroIcon}
          size={isDivCard ? 44 : 32}
          height={32}
          glowWidth={isDivCard ? 70 : 64}
          glowHeight={isDivCard ? 50 : 64}
        />
      )}
      <div className="grow basis-[10em] min-w-0 break-words">
        <div className="font-bold text-sm" style={{ color }}>
          {heroName}
        </div>
        {heroName !== baseType && <div className="text-text-dim text-[11px]">{baseType}</div>}
        {(areaLevel || (heistJobs?.length ?? 0) > 0) && (
          <div className="text-text-dim text-[10px] flex gap-2 mt-[2px] flex-wrap">
            {areaLevel && (
              <span>
                {m.price_check_area_level()} <span className="text-text font-semibold">{areaLevel}</span>
              </span>
            )}
            {heistJobs?.map((job) => (
              <span key={job.skill}>
                {job.skill}: <span className="text-text font-semibold">{m.price_check_lv({ level: job.level })}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1 items-end max-w-full ml-auto">
        {/* Dust + Ninja price + stack pricing chips */}
        {(showPrice || showDust) && (
          <div className="flex items-center gap-1 flex-wrap justify-end">
            {showDust && (
              <InfoChip icon={dustIcon}>
                <span className="text-white font-semibold">
                  {dustInfo!.upTo ? `~${dustInfo!.value.toLocaleString()}` : dustInfo!.value.toLocaleString()}
                </span>
              </InfoChip>
            )}
            {showPrice && priceInfo && (
              <NinjaPriceChip
                baseType={baseType}
                priceInfo={priceInfo}
                chaosPerDivine={chaosPerDivine}
                divineGraph={divineGraph}
              />
            )}
            {priceInfo && stackSize != null && stackSize > 1 && (
              <PriceChip
                chaosValue={priceInfo.chaosValue * stackSize}
                chaosPerDivine={chaosPerDivine}
                label={`${stackSize}x =`}
                size="sm"
              />
            )}
            {priceInfo && maxStackSize != null && maxStackSize > 1 && maxStackSize !== stackSize && (
              <PriceChip
                chaosValue={priceInfo.chaosValue * maxStackSize}
                chaosPerDivine={chaosPerDivine}
                label={`${maxStackSize}x =`}
                size="sm"
              />
            )}
          </div>
        )}
        {/* Exchange rate row -- "Open in" chip sits to the left of the chaos/divine rate */}
        <div className="flex flex-wrap items-center gap-1 justify-end">
          {(onOpenWiki || onOpenPoeDb || onOpenNinja || craftUrl) && (
            <InfoChip className="!px-[3px]">
              {onOpenWiki && (
                <ExternalLinkButton
                  label={m.price_check_link_wiki()}
                  title={m.price_check_link_wiki_title()}
                  onClick={onOpenWiki}
                />
              )}
              {onOpenPoeDb && (
                <ExternalLinkButton
                  label={m.price_check_link_poedb()}
                  title={m.price_check_link_poedb_title()}
                  onClick={onOpenPoeDb}
                />
              )}
              {onOpenNinja && (
                <ExternalLinkButton
                  label={m.price_check_link_ninja()}
                  title={m.price_check_link_ninja_title()}
                  onClick={onOpenNinja}
                />
              )}
              {craftUrl && (
                <ExternalLinkButton
                  label={m.price_check_link_craft()}
                  title={m.price_check_link_craft_title()}
                  onClick={() => window.api.openExternal(craftUrl)}
                />
              )}
            </InfoChip>
          )}
          <ExchangeRateChip rates={rates} />
        </div>
      </div>
    </div>
  )
}
