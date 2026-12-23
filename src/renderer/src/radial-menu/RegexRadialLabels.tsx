import type { RadialSlice } from '@shared/contracts/radial'
import { m } from '@shared/paraglide/messages.js'
import { textColorForBg } from '@renderer/shared/regex-preset-colors'
import { clampCenter, type Pt, slicePosition } from './geometry'

/** Leave room for the longest visible label on either side, and enough
 *  vertical separation between north and the diagonals at minimum scale. */
export function regexLayout(cursor: Pt, ringRadius: number, paged: boolean) {
  const radius = Math.max(92, ringRadius + 36)
  const win = { width: window.innerWidth, height: window.innerHeight }
  const width = Math.max(48, Math.min(148, win.width / 2 - radius - 6))
  // A three-line name extends 26px above and below its anchor. Keep the
  // paging hint below that and allow another 14px for north/south labels.
  const center = clampCenter(cursor, win, radius + width + 6, radius + (paged ? 72 : 46))
  return { center, radius, width }
}

/** A long label can extend past the edge of its angular sector. Pointing
 *  directly at its text should always pick the preset that text names. */
export function labelIndex(target: EventTarget | null): number | null {
  const index =
    target instanceof HTMLElement ? target.closest<HTMLElement>('[data-regex-index]')?.dataset.regexIndex : undefined
  return index === undefined ? null : Number(index)
}

/** First letter or number of a preset name. Null when it has neither. */
export function presetInitial(name: string): string | null {
  return name.match(/[\p{L}\p{N}]/u)?.[0].toLocaleUpperCase() ?? null
}

/** The preset's initial on its saved colour. The stroke inherits so it still
 *  flips with the other ring icons when the puck arrives. */
export function RegexInitialBadge({ initial, color }: { initial: string; color?: string }): JSX.Element {
  return (
    <span
      data-testid="regex-initial"
      className="flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] border-current bg-bg-card"
      style={{ backgroundColor: color }}
    >
      <span
        className="text-[12px] leading-none font-bold"
        style={{ color: color ? textColorForBg(color) : 'var(--text)' }}
      >
        {initial}
      </span>
    </span>
  )
}

export function RegexRadialLabels({
  layout: { center, radius, width },
  slices,
  selected,
  page,
  pages,
}: {
  layout: ReturnType<typeof regexLayout>
  slices: RadialSlice[]
  selected: number | null
  page: number
  pages: number
}): JSX.Element {
  return (
    <>
      {slices.map((slice, i) => {
        const vertical = i === 0 || i * 2 === slices.length
        const { x, y } = slicePosition(center, i, slices.length, vertical ? radius + 14 : radius)
        const align = vertical ? '-50%' : x < center.x ? '-100%' : '0'
        const active = i === selected
        return (
          <div
            key={slice.id}
            data-regex-index={i}
            className={`absolute pointer-events-auto rounded border bg-bg-solid px-2 py-1 text-[11px] leading-[14px] font-semibold text-text ${
              active ? 'z-10 border-accent' : 'border-border'
            }`}
            style={{ left: x, top: y, transform: `translate(${align}, -50%)`, width: 'max-content', maxWidth: width }}
          >
            <span className={active ? 'line-clamp-3 break-words' : 'block truncate'}>{slice.label}</span>
          </div>
        )
      })}
      {pages > 1 && (
        <div
          className="absolute -translate-x-1/2 rounded bg-bg-solid px-2 py-1 text-[10px] text-text tabular-nums whitespace-nowrap"
          style={{ left: center.x, top: center.y + radius + 46 }}
        >
          {m.regex_radial_pages({ page: page + 1, total: pages })}
        </div>
      )}
    </>
  )
}
