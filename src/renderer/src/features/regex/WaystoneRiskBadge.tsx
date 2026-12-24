import { Attention, Dot, Help, Skull } from '@icon-park/react'
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { DANGER_COLORS } from '@shared/data/regex/map-mods'
import type { WaystoneRisk } from '@shared/data/regex/waystone-mods'
import { m } from '@shared/paraglide/messages.js'
import { localizeDangerLabel } from './map-mod-groups'

const icons = { lethal: Skull, dangerous: Skull, annoying: Attention, mild: Dot, unrated: Help }

// Solid shapes: the house two-tone style reads as a bare outline at this size.
// The eyes and marks take the panel color, so they look cut out.
const solid = {
  theme: 'multi-color' as const,
  fill: ['currentColor', 'currentColor', 'var(--bg-card)', 'var(--bg-card)'],
  size: 14,
  style: { display: 'flex' },
}

// The reviewed JSON contains only parameterless message IDs. Resolve them at
// display time in the app locale, independently of the selected regex language.
function message(key: string): string {
  return m[key as Extract<keyof typeof m, `regex_waystone_risk_${string}`>]()
}

// One description shows per list. Hover wins, and the focused badge gets its
// description back when the hover ends.
interface ActiveBadges {
  hovered: string | null
  focused: string | null
}
const NONE: ActiveBadges = { hovered: null, focused: null }
const RiskContext = createContext<[ActiveBadges, Dispatch<SetStateAction<ActiveBadges>>] | null>(null)

export function WaystoneRiskGroup({ children }: { children: ReactNode }): JSX.Element {
  const active = useState(NONE)
  return <RiskContext.Provider value={active}>{children}</RiskContext.Provider>
}

// Focus can scroll the list after the tooltip mounts. Measure again in viewport
// coordinates so the portal follows the badge even in a scaled overlay.
function positionTooltip(button: HTMLButtonElement, tip: HTMLDivElement) {
  const rect = button.getBoundingClientRect()
  const row = button.parentElement?.getBoundingClientRect() ?? rect
  const scale = button.offsetWidth ? rect.width / button.offsetWidth : 1
  const gap = 8
  const vw = window.innerWidth
  const vh = window.innerHeight
  tip.style.transform = `scale(${scale})`
  tip.style.maxWidth = `${(vw - 2 * gap) / scale}px`
  tip.style.maxHeight = `${(vh - 2 * gap) / scale}px`
  const { width, height } = tip.getBoundingClientRect()
  // At extreme zoom a wrapped row can fill the screen. Keep at least the
  // badge itself clear in that case.
  const bounds = Math.max(row.top, vh - row.bottom) < vh / 4 ? rect : row
  const below = vh - bounds.bottom - 2 * gap
  const above = bounds.top - 2 * gap
  const right = vw - row.right - 2 * gap
  const left = row.left - 2 * gap

  // Prefer the space below or above the whole row. With enlarged text, the
  // space beside the overlay may be the only place for a long translation.
  if (height > Math.max(above, below) && Math.max(left, right) >= (width * 2) / 3) {
    tip.style.maxWidth = `${Math.max(left, right) / scale}px`
    const side = tip.getBoundingClientRect()
    const center = (rect.top + rect.bottom - side.height) / 2
    tip.style.left = `${right >= left ? row.right + gap : row.left - gap - side.width}px`
    tip.style.top = `${Math.max(gap, Math.min(center, vh - side.height - gap))}px`
    return
  }

  // On narrow screens, let the text scroll in the larger free area.
  const useBelow = height <= below || below >= above
  const available = Math.max(above, below)
  tip.style.maxHeight = `${available / scale}px`
  tip.style.left = `${Math.max(gap, Math.min(rect.right, vw - gap) - width)}px`
  tip.style.top = `${useBelow ? bounds.bottom + gap : Math.max(gap, bounds.top - gap - height)}px`
}

export function WaystoneRiskBadge({ label, risk }: { label: string; risk?: WaystoneRisk }): JSX.Element {
  const level = risk?.level ?? 'unrated'
  const Icon = icons[level]
  const color = level === 'unrated' || level === 'mild' ? 'var(--text-dim)' : DANGER_COLORS[level]
  const title = localizeDangerLabel(level)
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const [active, setActive] = useContext(RiskContext)!
  const { hovered, focused } = active
  const open = (hovered ?? focused) === id
  const tracked = hovered === id || focused === id

  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setActive((current) => ({
      hovered: current.hovered === id ? null : current.hovered,
      focused: current.focused === id ? null : current.focused,
    }))
  }, [id, setActive])

  useEffect(() => () => clearTimeout(timer.current), [])
  // A new keyboard focus takes precedence over a pending hover.
  useEffect(() => {
    if (focused) clearTimeout(timer.current)
  }, [focused])

  useLayoutEffect(() => {
    const button = anchor.current
    const tip = tooltip.current
    // A focused badge hidden behind a hover still has to notice scrolling away.
    if (!tracked || !button) return
    const position = () => {
      if (!open || !tip) return
      positionTooltip(button, tip)
      tip.style.pointerEvents = tip.scrollHeight > tip.clientHeight ? 'auto' : 'none'
    }
    const onScroll = (event: Event) => {
      if (event.target === tip) return
      if (event.target instanceof Element && event.target.contains(button)) {
        const list = event.target.getBoundingClientRect()
        const rect = button.getBoundingClientRect()
        if (rect.bottom < list.top || rect.top > list.bottom) return hide()
      }
      position()
    }
    function dismiss(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setActive(NONE)
    }
    position()
    window.addEventListener('keydown', dismiss, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', position)
    return () => {
      window.removeEventListener('keydown', dismiss, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', position)
    }
  }, [open, tracked, hide, setActive])

  return (
    <button
      ref={anchor}
      type="button"
      className="flex items-center justify-center w-8 h-6 shrink-0 bg-transparent border-none rounded cursor-help hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
      style={{ color }}
      aria-label={m.regex_waystone_danger_label({ level: title, mod: label })}
      aria-describedby={open ? id : undefined}
      onMouseEnter={() => {
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setActive((current) => ({ ...current, hovered: id })), 200)
      }}
      onMouseLeave={() => {
        const tip = tooltip.current
        if (!tip || tip.scrollHeight <= tip.clientHeight) return hide()
        // Allow the pointer to cross the gap to a scrollable tooltip.
        clearTimeout(timer.current)
        timer.current = setTimeout(hide, 350)
      }}
      onKeyDown={(event) => {
        const tip = tooltip.current
        if (!tip || tip.scrollHeight <= tip.clientHeight) return
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        tip.scrollTop += event.key === 'ArrowDown' ? 40 : -40
      }}
      onFocus={() => {
        clearTimeout(timer.current)
        setActive({ hovered: null, focused: id })
      }}
      onBlur={hide}
      onClick={(e) => {
        e.stopPropagation()
        setActive((current) => ({ ...current, hovered: id }))
      }}
    >
      <Icon aria-hidden="true" {...solid} />
      {level === 'lethal' && <Skull aria-hidden="true" {...solid} />}
      {open &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            ref={tooltip}
            onMouseEnter={() => clearTimeout(timer.current)}
            className="fixed z-[100] origin-top-left overflow-y-auto overscroll-contain break-words bg-bg-card border border-border rounded-md shadow-lg w-[24em] px-3 py-2 text-[12px] leading-snug text-text"
          >
            <div className="flex items-center gap-2 mb-1">
              <strong style={{ color }}>{title}</strong>
              {risk && <span className="text-text-dim">{m.regex_waystone_danger_estimate()}</span>}
            </div>
            {risk ? message(risk.reason) : m.regex_waystone_danger_unknown()}
            {risk?.combination && (
              <div className="mt-1.5">
                <strong className="block text-accent">{m.regex_waystone_danger_combo()}</strong>
                {message(risk.combination)}
              </div>
            )}
            {risk?.mitigation && (
              <div className="mt-1.5">
                <strong className="block text-accent">{m.regex_waystone_danger_help()}</strong>
                {message(risk.mitigation)}
              </div>
            )}
          </div>,
          document.body,
        )}
    </button>
  )
}
