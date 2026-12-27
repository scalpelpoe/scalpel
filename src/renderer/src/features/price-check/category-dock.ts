/** How far below its landing spot a heading starts to slide along its line. */
export const DOCK_TRAVEL_PX = 72

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))
const smooth = (n: number): number => n * n * (3 - 2 * n)
const lerp = (from: number, to: number, t: number): number => from + (to - from) * t

export interface DockChip {
  left: number
  width: number
  /** Distance of its heading from the top of the scroller, or null when it has no heading to come from. */
  y: number | null
}

export interface DockInput {
  /** Active categories, in bar order. */
  chips: DockChip[]
  barWidth: number
  barHeight: number
  /** Width of the "+N" chip, which takes over where the bar runs out. */
  moreWidth: number
  /** Space between chips, and between the bar's edge and the last one. */
  gap: number
  /** The first heading's distance from the top. It sits in the bar itself, so it lands at 0. */
  firstY: number
  /** How far the list is scrolled. At 0 every heading is at rest, however close to the top it is. */
  scrolled: number
  /** Headings swap places instead of travelling. */
  still?: boolean
}

export interface DockedChip {
  fits: boolean
  docked: boolean
  /** 0 = heading at rest in the list, 1 = lined up with its place in the bar. */
  travel: number
  /** 0 = its heading is just below the bar, 1 = in its place. */
  landed: number
  /** Where its heading is headed: its own place, or the "+N" chip's. */
  slot: number
}

export interface DockLayout {
  chips: DockedChip[]
  /** Docked categories that have no room of their own, and where their "+N" goes. */
  moreCount: number
  moreLeft: number
  /** Right end of the last chip in the bar, growing as the next one lands. 0 = nothing docked. */
  end: number
  /** The first heading's travel: how far the bar has turned from a heading into a bar. */
  settled: number
}

/** Place every category for one scroll position. Pure: the bar reads the DOM, asks this, then writes. */
export function dockLayout(input: DockInput): DockLayout {
  const { chips, barWidth, barHeight, moreWidth, gap, firstY, scrolled, still } = input
  const right = (c: DockChip): number => c.left + c.width
  const room = barWidth - gap

  let fitting = chips.length
  if (chips.length > 0 && right(chips[chips.length - 1]) > room) {
    fitting = chips.findIndex((c) => right(c) + gap + moreWidth > room)
    if (fitting < 0) fitting = chips.length - 1
  }
  const moreLeft = fitting < chips.length ? chips[fitting].left : 0

  const travelTo = (y: number, landing: number): number => {
    if (scrolled <= 0) return 0
    if (still) return y <= 0.5 ? 1 : 0
    // A heading that starts near the top has less scroll to make the trip in.
    const distance = Math.min(DOCK_TRAVEL_PX, y + scrolled - landing)
    return distance > 0 ? smooth(clamp01(1 - (y - landing) / distance)) : 1
  }

  let end = 0
  let moreCount = 0
  const placed = chips.map((chip, i): DockedChip => {
    const y = chip.y ?? firstY
    const inBar = chip.y == null || chip.y === firstY
    const docked = scrolled > 0 && y <= 0.5
    const travel = travelTo(y, inBar ? 0 : barHeight)
    const landed = docked ? 1 : inBar || still || barHeight <= 0 ? 0 : clamp01(1 - y / barHeight)
    const fits = i < fitting
    end = lerp(end, fits ? right(chip) : moreLeft + moreWidth, landed)
    if (docked && !fits) moreCount++
    return { fits, docked, travel, landed, slot: fits ? chip.left : moreLeft }
  })
  return { chips: placed, moreCount, moreLeft, end, settled: travelTo(firstY, 0) }
}
