import { useState } from 'react'
import { Down, Up } from '@icon-park/react'
import type { ModHighlight } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'
import { MOD_COLORS } from './mod-colors'
import type { ModComparison } from './listing-mods'

interface ModLineProps {
  text: string
  color: string
  comparison?: ModComparison
  /** Which side of the search to highlight. */
  highlight?: ModHighlight
  tierInfo?: { tier: string; name: string; ranges: string }
}

function formatTierLabel(tier: string): string {
  if (!tier) return ''
  // P0, P1, S2 etc -> [P0], [S2]
  return `[${tier}]`
}

function formatHoverText(tierInfo: { tier: string; name: string; ranges: string }): string {
  const type = tierInfo.tier.startsWith('P') ? 'Prefix' : tierInfo.tier.startsWith('S') ? 'Suffix' : ''
  const parts: string[] = []
  if (type) parts.push(type)
  if (tierInfo.name) parts.push(`"${tierInfo.name}"`)
  if (tierInfo.tier) parts.push(`Tier: ${tierInfo.tier.slice(1)}`)
  if (tierInfo.ranges) parts.push(`(${tierInfo.ranges})`)
  return parts.join(' ')
}

export function ModLine({ text, color, tierInfo, comparison, highlight = 'none' }: ModLineProps): JSX.Element {
  const [hovered, setHovered] = useState(false)
  const highlighted =
    comparison != null &&
    (highlight === 'unsearched' ? comparison === 'extra' : highlight === 'searched' && comparison !== 'extra')
  const roll = typeof comparison === 'object' ? comparison : undefined
  const padding = tierInfo?.tier ? 30 : roll ? 16 : highlighted ? 5 : 0
  let label: string | undefined
  if (roll) {
    label =
      roll.direction === 'up'
        ? m.trade_better_roll({ value: roll.original })
        : m.trade_worse_roll({ value: roll.original })
  } else if (highlighted) label = comparison === 'extra' ? m.trade_extra_mod() : m.trade_searched_mod()

  return (
    <div
      className="text-[10px] relative text-center cursor-default select-none"
      title={label}
      style={{
        paddingInline: padding,
        background: highlighted ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : undefined,
        boxShadow: highlighted ? 'inset -2px 0 var(--accent)' : undefined,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {tierInfo?.tier && (
        <span
          className="absolute top-0 left-0 transition-opacity duration-100"
          style={{
            opacity: hovered ? 0 : 1,
            color: tierInfo.tier.startsWith('P')
              ? MOD_COLORS.tierPrefix
              : tierInfo.tier.startsWith('S')
                ? MOD_COLORS.tierSuffix
                : 'rgba(255,255,255,0.6)',
          }}
        >
          {formatTierLabel(tierInfo.tier)}
        </span>
      )}
      <span
        className="transition-opacity duration-100"
        style={{
          color: highlighted ? `color-mix(in srgb, ${color} 72%, white)` : color,
          opacity: hovered && tierInfo?.tier ? 0 : 1,
        }}
      >
        {text}
      </span>
      {roll && (
        <span role="img" aria-label={label} className="absolute right-0 top-0 flex h-[15px] items-center">
          {roll.direction === 'up' ? (
            <Up size={12} strokeWidth={5} fill="var(--match-hover)" />
          ) : (
            <Down size={12} strokeWidth={5} fill="var(--danger)" />
          )}
        </span>
      )}
      {tierInfo?.tier && (
        <span
          className="absolute inset-0 flex items-center justify-center text-white/70 transition-opacity duration-100 pointer-events-none"
          style={{ opacity: hovered ? 1 : 0 }}
        >
          {formatHoverText(tierInfo)}
        </span>
      )}
    </div>
  )
}
