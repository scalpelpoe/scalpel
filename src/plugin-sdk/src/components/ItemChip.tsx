import { POE_CDN } from '../../../shared/endpoints'
import { getScalpelGlobal } from '../runtime-helpers/scalpel-global'

export interface ItemChipProps {
  name: string
  itemClass?: string
  onClick?: () => void
  title?: string
}

function getChipIcon(name: string, itemClass?: string): { url: string; isDivCard: boolean } | null {
  const { iconMap, divCardArtMap } = getScalpelGlobal()
  const isDivCard = itemClass === 'Divination Cards'
  if (isDivCard) {
    const art = divCardArtMap.get(name)
    if (art) return { url: `${POE_CDN}/image/divination-card/${art}.png`, isDivCard: true }
  }
  // Check if name matches a div card even without explicit itemClass
  const art = divCardArtMap.get(name)
  if (art) return { url: `${POE_CDN}/image/divination-card/${art}.png`, isDivCard: true }
  const icon = iconMap[name]
  if (icon) return { url: icon, isDivCard: false }
  return null
}

export function ItemChip({ name, itemClass, onClick, title }: ItemChipProps): JSX.Element {
  const icon = getChipIcon(name, itemClass)
  const isDivCard = icon?.isDivCard ?? false

  return (
    <span
      onClick={onClick}
      className="item-chip text-white inline-flex items-center rounded text-[11px] leading-none transition-[background] duration-100 relative overflow-hidden"
      data-clickable={onClick ? '' : undefined}
      style={{
        gap: isDivCard ? 6 : 4,
        padding: isDivCard ? '0 8px 0 0' : '3px 8px',
      }}
      title={title}
    >
      {icon && !isDivCard && (
        <img
          src={icon.url}
          alt=""
          className="chip-glow absolute -left-3 top-1/2 w-20 h-20 object-contain pointer-events-none transition-[opacity,scale] duration-200"
        />
      )}
      {icon &&
        (isDivCard ? (
          <img src={icon.url} alt="" className="self-stretch w-7 object-cover relative z-[1] rounded-l-[3px]" />
        ) : (
          <img src={icon.url} alt="" className="w-3.5 h-3.5 object-contain relative z-[1]" />
        ))}
      <span className="relative z-[1] leading-none">{name}</span>
    </span>
  )
}
