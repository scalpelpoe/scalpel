import { useRef, useState } from 'react'
import { SortFour, Star } from '@icon-park/react'
import { ScrubInput } from '../../components/primitives/ScrubInput'
import { scrubAccumulate, snapToStep } from '../../components/primitives/scrub-math'
import { LearnedIcon } from './LearnedIcon'
import { type FilterContextMenu, openFilterMenu } from './override-menu'
import { OverrideIcon } from './OverrideIcon'
import { scopeLabel } from './overrides'
import { isOverridable } from '@shared/price-check-overrides'
import { divCardArtMap, RARITY_COLORS } from '../../shared/constants'
import { MOD_SOURCE_ICONS, getModSourceLabel } from '../../shared/item-display'
import { m } from '@shared/paraglide/messages.js'
import { getModColor, MOD_BOLD_TYPES, uniqueToBase } from './constants'
import type { StatFilter } from './types'
import { statDecimals, statLimit } from './stat-ranges'
import { useChipFit } from './use-chip-fit'
import { zebraRowBg } from '../../shared/utils'
import { valueToTier } from '@shared/data/tiers/resolve'

/** Tint static-box text by the value's item type. Used by Ultimatum chips
 *  whose value is a literal item name - unique flasks for Sacrifice, unique
 *  names or div card names for Specific Reward. Falls back to default text
 *  color for category labels (Currency / Mirrored Rare / etc.) and challenge
 *  names that aren't items. */
function getStaticValueColor(value: string): string | undefined {
  if (uniqueToBase[value]) return RARITY_COLORS.Unique
  if (divCardArtMap.has(value)) return RARITY_COLORS.Divination
  return undefined
}

/** Read-only value box styled to match ScrubInput but without the scrubber.
 *  Used for non-numeric stat filters (Ultimatum challenge/reward/input/output)
 *  where the value is a string id baked at parse time. The user can't change
 *  it without an actual text input - that's a bigger UI investment we don't
 *  need right now since these filters are always pre-filled from the item. */
function StaticValueBox({ value }: { value: string }): JSX.Element {
  const tint = getStaticValueColor(value)
  return (
    <div
      className="min-h-7 flex items-center px-2 rounded-[3px] text-[13px] select-none"
      style={{
        width: 170,
        background: 'rgba(0,0,0,0.3)',
        color: tint ?? 'var(--text)',
        cursor: 'default',
      }}
      title={value}
    >
      <span className="min-w-0 break-words">{value}</span>
    </div>
  )
}

function formatRange(range: { min: number; max: number }): string {
  const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1))
  return `${fmt(range.min)}-${fmt(range.max)}`
}

/**
 * Determine the text tint when the search criteria (min/max scrubber values)
 * exceed what a unique mod can legitimately roll.
 *   - Outside roll range → orange (possibly findable via Volatile Vaal Orb)
 *   - More than ~22% beyond either end of the range → red (impossible even with vaal)
 *
 * Both PoE1 and PoE2 let Vaal/corruption over-roll a unique affix ~22% past its
 * base range, so each bound is extended OUTWARD by 22% of its own magnitude. This
 * is sign-aware: a negative range like a "fewer enemies Surrounded" roll of -4
 * over-rolls to -5, so -5 stays orange (vaal-reachable), not red. A sign-naive
 * min*0.78 / max*1.22 would shrink a negative range and flag legitimate over-rolls.
 */
export function getSearchTint(
  searchMin: number | null,
  searchMax: number | null,
  range: { min: number; max: number } | undefined,
  itemRarity: string,
  type: string,
): string | null {
  if (!range) return null
  if (itemRarity !== 'Unique') return null
  if (type !== 'explicit' && type !== 'fractured' && type !== 'crafted') return null
  const exceeds = (v: number | null): boolean => v != null && (v > range.max || v < range.min)
  const exceedsVaal = (v: number | null): boolean => {
    if (v == null) return false
    const vaalMin = Math.round(range.min - 0.22 * Math.abs(range.min))
    const vaalMax = Math.round(range.max + 0.22 * Math.abs(range.max))
    return v > vaalMax || v < vaalMin
  }
  if (!exceeds(searchMin) && !exceeds(searchMax)) return null
  if (exceedsVaal(searchMin) || exceedsVaal(searchMax)) return '#ef5350'
  return '#ff9800'
}

function TierBadge({ label, opacity = 1 }: { label: string; opacity?: number }): JSX.Element {
  return (
    <span
      className="inline-block rounded-[2px] px-[2px] py-[1px] font-bold leading-none text-bg-solid"
      style={{ background: 'var(--accent)', opacity }}
    >
      {label}
    </span>
  )
}

export function StatFilterRow({
  f,
  i,
  rowIdx,
  toggleFilter,
  updateFilterMin,
  updateFilterMax,
  itemRarity,
  onRowContextMenu,
  fadeUnchecked = true,
}: {
  f: StatFilter
  i: number
  rowIdx: number
  toggleFilter: (i: number) => void
  updateFilterMin: (i: number, val: string) => void
  updateFilterMax: (i: number, val: string) => void
  itemRarity: string
  onRowContextMenu: FilterContextMenu
  /** False when the tradeNoFadeUnchecked accessibility setting is on. */
  fadeUnchecked?: boolean
}): JSX.Element {
  // Mute the modifier's hue while keeping its text and controls readable.
  const color = getModColor(f.type, f.foulborn)
  const labelColor = fadeUnchecked && !f.enabled ? `color-mix(in srgb, ${color} 40%, var(--text-dim))` : color
  const minTint = getSearchTint(f.min, null, f.modRange, itemRarity, f.type)
  const maxTint = getSearchTint(null, f.max, f.modRange, itemRarity, f.type)
  const decimals = statDecimals(f)
  const MAX_VALUE = statLimit(f)
  const [hovered, setHovered] = useState(false)
  const hasTier = f.modTier != null && f.modTier > 0
  const hasRange = !!f.modRange
  const ladder = f.tierLadder && f.tierLadder.length > 0 ? f.tierLadder : null
  const mult = f.tierQualityMult && f.tierQualityMult > 0 ? f.tierQualityMult : 1
  const ladderMin = ladder ? ladder[0].range.min * mult : 0
  const ladderMax = ladder ? ladder[ladder.length - 1].range.max * mult : 0
  const step = decimals > 0 ? 1 / 10 ** decimals : 1

  // Live chip text: when a ladder is present, reflect the tier the current min sits in.
  // Divide by mult to map the current modified min back to the unmodified ladder space.
  const liveTier = ladder ? valueToTier(ladder, (f.min ?? ladderMin) / mult) : null
  const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(decimals || 1))
  // Split the chip into the tier token (bolded) and the range (normal weight).
  const tierLabel = ladder ? `T${liveTier!.tier}` : hasTier ? `T${f.modTier}` : ''
  // A summed row has no tier of its own, so show the rolls that make it up.
  const rolls = f.mergedRolls ?? []
  const rollsLabel = rolls.map((r) => (r.tier ? `T${r.tier} ${r.value}` : String(r.value))).join(' + ')
  const rangeLabel = ladder
    ? `(${fmt(liveTier!.range.min)}-${fmt(liveTier!.range.max)})`
    : hasRange
      ? `(${formatRange(f.modRange!)})`
      : ''
  // Brighten the accent badge for better tiers: the worst tier in the ladder gets
  // 50% opacity, the best (lowest tier number) gets 100%, linear in between.
  const tierNums = ladder ? ladder.map((t) => t.tier) : []
  const bestNum = tierNums.length ? Math.min(...tierNums) : 0
  const worstNum = tierNums.length ? Math.max(...tierNums) : 0
  const tierOpacity =
    ladder && liveTier && worstNum > bestNum ? 0.5 + (0.5 * (worstNum - liveTier.tier)) / (worstNum - bestNum) : 1
  const showChip = (hovered || !!ladder || !!rollsLabel) && (hasTier || hasRange || !!ladder || !!rollsLabel)
  // A chip that doesn't fit beside the text sits over the end of it, and the text fades out before it. Pointing
  // at the text swaps them. The chip keeps its place while hidden, so moving onto it brings it back.
  const labelRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const chipRef = useRef<HTMLSpanElement>(null)
  const chipFit = useChipFit(
    labelRef,
    textRef,
    chipRef,
    showChip ? `${f.text} ${tierLabel} ${rangeLabel} ${rollsLabel}` : '',
  )
  const [textHovered, setTextHovered] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const chipOver = showChip && chipFit.over
  const readingText = chipOver && chipFit.covers && textHovered && !scrubbing
  // Mercenary Warrant skills and supports are presence-only on trade -- a
  // support's tier is baked into its stat id, so there is nothing to dial. The
  // row is a pure toggle; min/max boxes would only invite input trade ignores.
  const presenceOnly = f.type === 'mercenary'

  const startTierScrub = (e: React.MouseEvent): void => {
    if (!ladder) return
    e.preventDefault()
    e.stopPropagation()
    // Scrubbing a disabled row implies the user wants it - turn it on.
    if (!f.enabled) toggleFilter(i)
    setScrubbing(true)
    document.body.style.cursor = 'ew-resize'
    document.body.classList.add('scrubbing')
    let lastX = e.clientX
    let acc = f.min ?? ladderMin
    const onMove = (me: MouseEvent): void => {
      const dx = me.clientX - lastX
      lastX = me.clientX
      acc = scrubAccumulate(acc, dx, step)
      const clamped = Math.min(ladderMax, Math.max(ladderMin, acc))
      updateFilterMin(i, String(snapToStep(clamped, step, decimals)))
      updateFilterMax(i, '')
    }
    const onUp = (): void => {
      setScrubbing(false)
      document.body.style.cursor = ''
      document.body.classList.remove('scrubbing')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      // The browser fires a click after this press on the common ancestor of the
      // mousedown/mouseup targets - which is the row, whose click toggles it. Drag
      // ends are often off the chip, so a chip-level handler can't catch it. Swallow
      // the next click globally (capture phase) so the scrub never toggles the row.
      const swallowClick = (ce: MouseEvent): void => {
        ce.stopPropagation()
        ce.preventDefault()
        window.removeEventListener('click', swallowClick, true)
      }
      window.addEventListener('click', swallowClick, true)
      // Safety net: if no click is synthesized, drop the listener on the next tick
      // so it never eats an unrelated later click.
      setTimeout(() => window.removeEventListener('click', swallowClick, true), 0)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <div
      data-reading-row
      className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-[2px] text-xs"
      style={{ background: zebraRowBg(rowIdx) }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onContextMenu={(e) => {
        if (isOverridable(f)) openFilterMenu(e, i, onRowContextMenu)
      }}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={f.enabled}
        aria-label={f.text}
        onClick={(e) => {
          e.stopPropagation()
          toggleFilter(i)
        }}
        className="w-4 h-4 min-w-[1.1em] min-h-[1.1em] p-0 shrink-0 rounded-[3px] cursor-pointer flex items-center justify-center transition-[background] duration-100"
        style={{
          background: f.enabled ? 'var(--accent)' : 'rgba(255,255,255,0.14)',
        }}
      >
        {f.enabled && <span className="text-[11px] text-bg-solid font-bold leading-none">&#10003;</span>}
      </button>
      <span
        ref={labelRef}
        onClick={() => toggleFilter(i)}
        className="relative min-w-0 grow basis-[min(12em,80%)] text-[13px] leading-snug break-words cursor-pointer select-none flex items-center gap-1"
        style={{
          color: labelColor,
          // A warrant support belongs to the skill above it -- indent so the rows
          // read as the item prints them, and dim it so the skill heads its block.
          fontWeight: MOD_BOLD_TYPES.has(f.type) ? 600 : f.mercenarySkillId ? 400 : f.type === 'mercenary' ? 600 : 400,
          ...(f.mercenarySkillId ? { paddingLeft: 12, opacity: 0.85 } : {}),
        }}
      >
        <span
          ref={textRef}
          onMouseEnter={() => setTextHovered(true)}
          onMouseLeave={() => setTextHovered(false)}
          className={`min-w-0 ${chipOver && chipFit.covers ? 'stat-text-under-chip' : ''}`}
          style={
            {
              '--chip-width': `${chipFit.width}px`,
              '--under-chip': readingText ? 1 : 0,
            } as React.CSSProperties
          }
        >
          {f.type === 'temple-key' && (
            <Star size={12} theme="filled" fill="#ffd700" className="inline-block align-[-1px] mr-1" />
          )}
          {(f.override || f.learned) && (
            <span
              title={
                f.override
                  ? m.price_check_override_tooltip({ scope: scopeLabel(f.override) })
                  : m.price_check_learned_tooltip()
              }
              className="inline-block align-[-2px] mr-1"
              style={{ color: 'var(--accent)' }}
            >
              {f.override ? <OverrideIcon size={12} /> : <LearnedIcon size={12} />}
            </span>
          )}
          {f.text}
          {f.modSource && (
            <img
              src={MOD_SOURCE_ICONS[f.modSource]}
              alt=""
              title={getModSourceLabel(f.modSource)}
              width={18}
              height={18}
              className="inline-block align-[-4px] -my-1 ml-[7px] object-contain"
            />
          )}
        </span>
        {showChip && (
          // One line of text tall, so the chip centres on the last line when it sits over it.
          <span className={`flex h-[1lh] items-center shrink-0 ${chipOver ? 'absolute right-0 bottom-0' : ''}`}>
            <span
              ref={chipRef}
              onMouseDown={ladder ? startTierScrub : undefined}
              title={ladder ? m.price_check_scrub_tier_title() : undefined}
              className={`inline-flex items-center gap-[4px] px-[5px] py-[2px] rounded text-[11px] leading-none bg-black/35 text-text-dim whitespace-nowrap shrink-0 ${
                chipOver ? '' : 'ml-[3px]'
              } transition-opacity duration-150`}
              style={{ cursor: ladder ? 'ew-resize' : 'default', opacity: readingText ? 0 : 1 }}
            >
              {/* Tier + range share one inline run so they sit on the same text
                baseline regardless of badge box height or font metrics. */}
              <span>
                {tierLabel && <TierBadge label={tierLabel} opacity={tierOpacity} />}
                {rangeLabel && (
                  <span className={`relative -top-[1px]${tierLabel ? ' ml-[4px]' : ''}`}>{rangeLabel}</span>
                )}
                {rolls.map((r, n) => (
                  <span key={n}>
                    {n > 0 && <span className="relative -top-[1px]"> + </span>}
                    {!!r.tier && <TierBadge label={`T${r.tier}`} />}
                    <span className={`relative -top-[1px]${r.tier ? ' ml-[4px]' : ''}`}>{r.value}</span>
                  </span>
                ))}
              </span>
              {ladder && (
                <SortFour
                  size={11}
                  theme="outline"
                  fill="currentColor"
                  style={{ transform: 'rotate(90deg)', opacity: 0.5 }}
                />
              )}
            </span>
          </span>
        )}
      </span>
      {f.type === 'ultimatum' ? (
        // Ultimatum filters are string-valued (challenge id, sacrifice item
        // name, etc). Show the human-readable clipboard text from `displayValue`
        // (e.g. "Defeat waves of enemies"); the trade query uses `option` (the
        // API id like "Exterminate") directly via the query builder.
        <StaticValueBox value={f.displayValue ?? (typeof f.option === 'string' ? f.option : '')} />
      ) : presenceOnly ? null : (
        <div className="ml-auto flex max-w-full flex-wrap justify-end gap-2">
          <ScrubInput
            label={`${f.text} ${m.price_check_min()}`}
            value={f.min}
            placeholder={m.price_check_min()}
            min={-MAX_VALUE}
            max={MAX_VALUE}
            defaultValue={f.max != null ? Math.floor(f.max * 0.8) || f.max : f.value}
            onChange={(val) => updateFilterMin(i, val == null ? '' : String(val))}
            color={minTint ?? undefined}
            decimals={decimals}
          />
          <ScrubInput
            label={`${f.text} ${m.price_check_max()}`}
            value={f.max}
            placeholder={m.price_check_max()}
            min={-MAX_VALUE}
            max={MAX_VALUE}
            defaultValue={f.min != null ? Math.ceil(f.min * 1.2) || f.min : f.value}
            // Never start below a min the user raised past the roll.
            scrubStart={f.value != null && f.min != null ? Math.max(f.value, f.min) : (f.value ?? f.min)}
            onChange={(val) => updateFilterMax(i, val == null ? '' : String(val))}
            color={maxTint ?? undefined}
            decimals={decimals}
          />
        </div>
      )}
    </div>
  )
}
