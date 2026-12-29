import { RemoveButton } from '@renderer/components/RemoveButton'
import { MOD_COLORS } from '@renderer/shared/trade-results/mod-colors'
import { ModLine } from '@renderer/shared/trade-results/ModLine'
import { RARITY_COLORS } from '@shared/rarity-colors'
import { type ReactNode, useState } from 'react'
import { t } from '../../messages'
import type { Game } from '../../site/location'
import { currencyIconUrl } from '../folder-icons'
import { SearchIcon } from './SearchIcon'

export interface CardMod {
  text: string
  kind: string
  tier?: string | null
  affixName?: string | null
}

export interface ListingCardProps {
  game: Game
  name: string
  /** The line under the name, or the title when there is no name. */
  typeLine: string
  rarity?: string
  /** The listing's own art, or null for the art of its base type. */
  icon: string | null
  price: { amount: number; currency: string } | null
  /** Groups get a line between them. */
  mods: ReadonlyArray<ReadonlyArray<CardMod>>
  corrupted?: boolean
  removeLabel: string
  removeDisabled?: boolean
  onRemove(): void
  /** The band at the bottom. */
  footer: ReactNode
}

function ItemArt({ game, icon, title }: { game: Game; icon: string | null; title: string }): JSX.Element {
  const [failed, setFailed] = useState(false)
  if (!icon || failed) return <SearchIcon search={{ game, title, slug: '', query: null }} size={40} />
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
function PricePill({ game, price }: Pick<ListingCardProps, 'game' | 'price'>): JSX.Element {
  if (!price)
    return (
      <span className="shrink-0 text-text-dim text-[11px] bg-black/30 rounded-full px-[10px] py-[3px]">
        {t('listing_no_price')}
      </span>
    )
  const icon = currencyIconUrl(game, price.currency)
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

/** One listing in the sidebar: the Pinned and Live pages. */
export function ListingCard({
  game,
  name,
  typeLine,
  rarity,
  icon,
  price,
  mods,
  corrupted,
  removeLabel,
  removeDisabled,
  onRemove,
  footer,
}: ListingCardProps): JSX.Element {
  const title = name || typeLine
  const sub = name ? typeLine : ''
  const color = rarity && Object.hasOwn(RARITY_COLORS, rarity) ? RARITY_COLORS[rarity] : undefined
  const groups = mods.filter((g) => g.length > 0)
  return (
    <li className="flex flex-col gap-[7px] rounded bg-black/20 p-2 shadow-[0_1px_4px_rgba(0,0,0,0.25)]">
      <div className="flex items-start gap-2">
        <ItemArt game={game} icon={icon} title={`${name} ${typeLine}`.trim()} />
        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-semibold leading-tight text-text" style={{ color }} title={title}>
            {title}
          </div>
          {sub && (
            <div className="truncate text-[11px] leading-tight text-text-dim" title={sub}>
              {sub}
            </div>
          )}
        </div>
        <PricePill game={game} price={price} />
        <RemoveButton label={removeLabel} disabled={removeDisabled} onClick={onRemove} />
      </div>
      {(groups.length > 0 || corrupted) && (
        <div className="flex flex-col gap-1 break-words leading-snug">
          {groups.map((group, g) => (
            // The groups never change on a listing, so the index is a stable key. Same for the mods.
            <div key={g} className={g > 0 ? 'pt-1 border-t border-white/[0.06]' : undefined}>
              {group.map((m, i) => (
                <ModLine
                  key={i}
                  text={m.text}
                  color={(Object.hasOwn(MOD_COLORS, m.kind) && MOD_COLORS[m.kind]) || MOD_COLORS.explicit}
                  tierInfo={m.tier ? { tier: m.tier, name: m.affixName ?? '', ranges: '' } : undefined}
                />
              ))}
            </div>
          ))}
          {corrupted && (
            <div className="text-[10px] font-semibold text-center text-danger">{t('listing_corrupted')}</div>
          )}
        </div>
      )}
      {/* The footer band of the live-search notification, out to the card's edges. Its border counts as padding. */}
      <div className="-mx-2 -mb-2 pl-3 pr-2 pt-[7px] pb-2 flex items-center gap-2 bg-bg-card border-t border-border rounded-b">
        {footer}
      </div>
    </li>
  )
}
