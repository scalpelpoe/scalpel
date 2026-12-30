import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { DOCK_TRAVEL_PX, dockLayout } from './category-dock'
import { DockCount, LINE_TOP, type StatSection, sectionLabel } from './StatSections'
import { m } from '@shared/paraglide/messages.js'

export type DockKey = StatSection | 'item'

export interface DockCategory {
  key: DockKey
  /** Active filters. Categories with none are left out. */
  count: number
}

/** Space between two categories in the bar. Matches the inset of the first one. */
const GAP_PX = 12
/** Space above the categories, to match the search row's space below them. At rest it is part of the gap above. */
const TOP_PX = 5
/** Pinned rows overlap by this much, or a listing shows through between them on a scaled display. */
const PINNED_OVERLAP_PX = 1

/** The list the bar sits in, and whichever box scrolls it: a short panel scrolls its header along too. */
function findScroller(within: Element): { list: HTMLElement; scroller: HTMLElement } | null {
  const list = within.closest<HTMLElement>('[data-dock-list]')
  if (!list) return null
  const outer = getComputedStyle(list).overflowY === 'visible' ? list.parentElement : null
  return { list, scroller: outer ?? list }
}

/** Layout pixels from the top of the scroller. The overlay is scaled, so rectangles are not layout pixels. */
function ruler(scroller: HTMLElement): (el: Element) => number {
  const view = scroller.getBoundingClientRect()
  const scale = (scroller.offsetWidth && view.width / scroller.offsetWidth) || 1
  return (el) => (el.getBoundingClientRect().top - view.top) / scale
}

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Put the first listing right under the pinned rows, if the player had scrolled further than that. */
export function returnToFirstResult(within: Element): void {
  const found = findScroller(within)
  const results = found?.list.querySelector('[data-dock-results]')
  if (!found || !results) return
  const search = found.list.querySelector<HTMLElement>('[data-dock-search]')
  const searchHeight = search && getComputedStyle(search).position === 'sticky' ? search.offsetHeight : 0
  const barHeight = Number.parseFloat(found.list.style.getPropertyValue('--dock-bar')) || 0
  const past = barHeight + searchHeight - 2 * PINNED_OVERLAP_PX - ruler(found.scroller)(results)
  if (past > 0) found.scroller.scrollTop -= past
}

/**
 * One line that stays at the top while the listings scroll, naming each category with active
 * filters. The section headings below ride up with the scroll and slide along their own line into
 * their place in it. The first heading is `heading`: it sits in the bar from the start, so the bar
 * is that heading's row until the others join it.
 *
 * Positions follow the scroll, so they are written straight to the elements, not through React.
 */
export function CategoryBar({
  categories,
  heading,
}: {
  categories: DockCategory[]
  /** The list's first section heading. Without one the bar takes no space and slides in from the top edge. */
  heading?: ReactNode
}): JSX.Element {
  const start = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const chipEls = useRef(new Map<DockKey, HTMLButtonElement>())

  const place = useRef(() => {})
  place.current = () => {
    const root = bar.current
    const box = surface.current
    const found = root && findScroller(root)
    if (!root || !box || !found || !start.current || !row.current || !line.current || !more.current) return
    const { list, scroller } = found

    // Read everything first, then write, so a scroll costs one layout at most.
    // Heights are measured from where the categories sit, so a heading at 0 is level with them.
    const fromTop = ruler(scroller)
    const top = (el: Element): number => fromTop(el) - TOP_PX
    const barHeight = box.offsetHeight - TOP_PX
    const startY = top(start.current)
    const headings = [...list.querySelectorAll<HTMLElement>('[data-dock]')].map((el) => {
      const inBar = root.contains(el)
      const label = el.querySelector<HTMLElement>('[data-dock-label]')
      const wire = el.querySelector<HTMLElement>('[data-dock-wire]')
      return {
        el,
        inBar,
        key: el.dataset.dock as DockKey,
        y: inBar ? Math.max(0, startY) : top(el),
        labelLeft: label?.offsetLeft ?? 0,
        wireLeft: wire?.offsetLeft ?? 0,
      }
    })
    const scale = (box.offsetWidth && box.getBoundingClientRect().width / box.offsetWidth) || 1
    const rowLeft = row.current.getBoundingClientRect().left
    const active = categories.flatMap(({ key }) => {
      const el = chipEls.current.get(key)
      if (!el) return []
      // Not offsetLeft: it rounds, and the heading would jump by that much as the chip takes over.
      const rect = el.getBoundingClientRect()
      return [{ key, el, left: (rect.left - rowLeft) / scale, width: rect.width / scale }]
    })
    const still = reducedMotion()
    const layout = dockLayout({
      chips: active.map(({ key, left, width }) => ({
        left,
        width,
        y: headings.find((h) => h.key === key)?.y ?? null,
      })),
      barWidth: box.offsetWidth,
      barHeight,
      moreWidth: more.current.offsetWidth,
      gap: GAP_PX,
      firstY: heading ? Math.max(0, startY) : startY,
      scrolled: scroller.scrollTop,
      still,
    })
    const pinnedSearch = list.querySelector<HTMLElement>('[data-dock-search]')
    const pinnedHeight = categories.length > 0 ? box.offsetHeight : 0
    const searchHeight = pinnedSearch?.offsetHeight ?? 0
    const searchStuck = pinnedSearch != null && fromTop(pinnedSearch) <= pinnedHeight

    list.style.setProperty('--dock-bar', `${pinnedHeight}px`)
    list.style.setProperty('--dock-search', `${searchHeight}px`)

    pinnedSearch?.toggleAttribute('data-stuck', searchStuck)

    const open = layout.chips.some((c) => c.docked)
    // A first heading with nothing active has no place in the bar. It holds the line until one that does arrives.
    const next = layout.chips[0]
    const nextEnd = next ? next.slot + active[0].width : 0

    for (const h of headings) {
      const i = active.findIndex((c) => c.key === h.key)
      const chip = layout.chips[i]
      const travel = chip?.travel ?? (h.inBar ? (next?.travel ?? 0) : 0)
      const end = chip ? chip.slot + active[i].width : nextEnd
      const shift = chip?.fits && !still ? (chip.slot - h.labelLeft) * travel : 0
      h.el.style.setProperty('--dock-x', `${shift}px`)
      h.el.style.setProperty('--dock-wire', `${still || (chip && !chip.fits) ? 0 : (end + 6 - h.wireLeft) * travel}px`)
      // The stub before the label stretches after it, except where another category fills that space. A heading
      // with no room in the bar fades where it is, and the line closes over it.
      const stretch = chip && !chip.fits && !still ? (h.wireLeft - 6) * Math.max(0, travel * 2 - 1) : shift
      h.el.style.setProperty('--dock-stub', String(h.inBar ? 1 : 1 + stretch / 6))
      h.el.style.setProperty('--dock-out', String(1 - Math.min(1, travel * 2)))
      h.el.style.setProperty('--dock-in', String(chip?.fits ? Math.max(0, travel * 2 - 1) : 0))
      // Gone by halfway when something else comes in on its row; otherwise it can take the whole trip.
      const haste = chip || active[0]?.key === 'item' ? 2 : 1
      h.el.style.setProperty('--dock-label', String(chip?.fits ? 1 : Math.max(0, 1 - travel * haste)))
      h.el.style.visibility = (chip?.docked ?? false) || (h.inBar && open) ? 'hidden' : ''
    }

    // Categories without a heading of their own come in on the first heading's row. If that one has a place in
    // the bar, it uncovers them as it slides there. If not, it fades out first.
    const first = headings.find((h) => h.inBar)
    const firstChip = layout.chips[active.findIndex((c) => c.key === first?.key)]
    const slides = first != null && firstChip?.fits && !still
    const uncovered = slides ? first.labelLeft + (firstChip.slot - first.labelLeft) * firstChip.travel : 0
    layout.chips.forEach((chip, i) => {
      const { el, key, left, width } = active[i]
      const rides = heading != null && !headings.some((h) => h.key === key)
      const riding = slides ? 1 : Math.max(0, chip.travel * 2 - 1)
      const arrival = chip.docked ? 1 : rides ? (chip.travel > 0 ? riding : 0) : heading ? 0 : chip.landed
      const covered = left + width + GAP_PX - uncovered
      el.style.clipPath = rides && slides && !chip.docked ? `inset(0 ${Math.max(0, covered)}px 0 0)` : ''
      el.style.visibility = chip.fits && arrival > 0 ? 'visible' : 'hidden'
      el.style.opacity = String(arrival)
    })
    more.current.style.visibility = layout.moreCount > 0 ? 'visible' : 'hidden'
    more.current.style.left = `${layout.moreLeft}px`
    more.current.textContent = `+${layout.moreCount || categories.length}`

    box.toggleAttribute('data-open', open)
    line.current.style.transform = `translateX(${layout.end + 6}px)`

    if (heading) {
      root.style.setProperty('--dock-plain', String(categories.length > 0 ? layout.settled : 0))
      box.style.visibility = ''
      box.style.transform = ''
    } else {
      const shown =
        barHeight > 0 && categories.length > 0
          ? Math.min(1, Math.max(0, -fromTop(start.current) / box.offsetHeight))
          : 0
      box.style.transform = still ? '' : `translateY(${(shown - 1) * 100}%)`
      box.style.visibility = shown > 0 ? '' : 'hidden'
    }
  }

  // Filters, listings and labels all change the layout, and every one of them renders this.
  useLayoutEffect(() => place.current())

  useLayoutEffect(() => {
    const found = bar.current && findScroller(bar.current)
    if (!found) return
    const update = (): void => place.current()
    // Which of the two boxes scrolls depends on the panel's height, and scroll events don't bubble.
    const outer = found.list.parentElement ?? found.list
    outer.addEventListener('scroll', update, { capture: true, passive: true })
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    resized?.observe(outer)
    for (const el of found.list.querySelectorAll('[data-dock-search], [data-dock-item]')) resized?.observe(el)
    return () => {
      outer.removeEventListener('scroll', update, { capture: true })
      resized?.disconnect()
    }
  }, [])

  function goTo(key: DockKey): void {
    const root = bar.current
    const found = root && findScroller(root)
    if (!root || !found) return
    const { list, scroller } = found
    const top = ruler(scroller)
    const target = key === 'item' ? null : list.querySelector<HTMLElement>(`[data-dock="${key}"]`)
    const y = target ? top(target) - (surface.current?.offsetHeight ?? 0) : 0
    // Stop where the heading is back at rest, with a few rows of the section before it in view.
    // The first one is next to the top already, so go all the way.
    const first = !target || root.contains(target)
    const destination = first ? 0 : Math.max(0, scroller.scrollTop + y - DOCK_TRAVEL_PX)
    const focusTarget =
      key === 'item'
        ? list.querySelector<HTMLElement>('[data-dock-item]')
        : (target?.querySelector<HTMLElement>('[data-dock-label]') ??
          target?.nextElementSibling?.querySelector<HTMLElement>('button'))
    // The clicked category leaves the bar on the way, so hand its focus to what it stood for.
    scroller.addEventListener(
      'scrollend',
      () => {
        if (document.activeElement === document.body || root.contains(document.activeElement)) {
          focusTarget?.focus({ preventScroll: true })
        }
      },
      { once: true },
    )
    scroller.scrollTo({ top: destination, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }

  const name = (key: DockKey): string => (key === 'item' ? m.price_check_section_item() : sectionLabel(key))
  const chipClass =
    'pointer-events-auto min-h-6 p-0 shrink-0 whitespace-nowrap rounded-none text-[12px] font-semibold uppercase tracking-wider bg-transparent hover:bg-transparent active:bg-transparent text-text-dim hover:text-text focus-visible:ring-2 focus-visible:ring-accent'

  const wireClass = 'invisible group-data-[open]/dock:visible absolute top-1/2 h-px bg-white/15 pointer-events-none'

  return (
    <>
      <div ref={start} className="h-0 shrink-0 -mb-[10px]" />
      <div
        ref={bar}
        className={`shrink-0 mx-[-14px] -mb-[10px] text-[12px] ${categories.length > 0 ? 'sticky top-0 z-20' : 'relative'} ${heading ? '' : 'h-0'}`}
        style={heading ? { marginTop: -TOP_PX } : undefined}
      >
        {/* On a scaled display the bar can land a pixel below the list's edge, and the listings show
            through there. The strip above it covers that, and the list clips the rest. Not a shadow:
            that costs the labels their subpixel text smoothing. */}
        <div
          ref={surface}
          className={`group/dock flex items-center min-h-6 bg-bg-solid overflow-x-clip before:content-[''] before:absolute before:inset-x-0 before:bottom-full before:h-[3px] before:bg-bg-solid ${heading ? 'relative' : 'absolute inset-x-0 top-0'}`}
          style={{ paddingTop: TOP_PX }}
        >
          {heading && (
            <>
              <div
                className="absolute inset-0"
                style={{
                  top: TOP_PX,
                  background: `linear-gradient(transparent ${LINE_TOP}, rgba(0,0,0,0.2) ${LINE_TOP})`,
                  opacity: 'calc(1 - var(--dock-plain, 0))',
                }}
              />
              <div className="relative w-full">{heading}</div>
            </>
          )}
          <div
            ref={row}
            className={`flex items-center gap-3 pl-3 ${heading ? 'absolute inset-0 pointer-events-none' : 'relative w-full'}`}
            style={heading ? { top: TOP_PX } : undefined}
          >
            <span className={`left-0 w-1.5 ${wireClass}`} />
            <span ref={line} className={`left-0 w-full ${wireClass}`} />
            {categories.map(({ key, count }) => (
              <button
                key={key}
                ref={(el) => {
                  if (el) chipEls.current.set(key, el)
                  else chipEls.current.delete(key)
                }}
                type="button"
                aria-label={`${name(key)} ${count}`}
                className={`invisible relative ${chipClass}`}
                onClick={() => goTo(key)}
              >
                <span className="relative -top-[0.06em]">
                  {name(key)}
                  <DockCount count={count} />
                </span>
              </button>
            ))}
            <button
              ref={more}
              type="button"
              className={`invisible absolute top-0 tabular-nums ${chipClass}`}
              title={categories.map(({ key, count }) => `${name(key)} ${count}`).join('\n')}
              onClick={() => goTo(categories[categories.length - 1].key)}
            />
          </div>
        </div>
      </div>
    </>
  )
}
