import { Attention, Dot, Help, Skull } from '@icon-park/react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DANGER_COLORS } from '@shared/data/regex/map-mods'
import type { WaystoneRisk } from '@shared/data/regex/waystone-mods'
import { m } from '@shared/paraglide/messages.js'
import { IP } from '../../shared/icon-config'
import { localizeDangerLabel } from './map-mod-groups'

const icons = { lethal: Skull, dangerous: Skull, annoying: Attention, mild: Dot, unrated: Help }

// The reviewed JSON contains only parameterless message IDs. Resolve them at
// display time in the app locale, independently of the selected regex language.
function message(key: string): string {
  return m[key as Extract<keyof typeof m, `regex_waystone_risk_${string}`>]()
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
  const [open, setOpen] = useState(false)

  function hide() {
    clearTimeout(timer.current)
    setOpen(false)
  }

  useEffect(() => () => clearTimeout(timer.current), [])

  // Render outside the scrolling list. The overlay can be scaled and the badge
  // sits near its right edge, so measure the wrapped tip before placing it.
  useLayoutEffect(() => {
    const button = anchor.current
    const tip = tooltip.current
    if (!open || !button || !tip) return
    const rect = button.getBoundingClientRect()
    const scale = button.offsetWidth ? rect.width / button.offsetWidth : 1
    const gap = 8
    tip.style.maxWidth = `${(window.innerWidth - gap * 2) / scale}px`
    tip.style.transform = `scale(${scale})`
    const { width, height } = tip.getBoundingClientRect()
    // A translated modifier, its subtitle and the reward line can wrap. Keep
    // the whole row readable even when the button is centred on several lines.
    const row = button.parentElement?.getBoundingClientRect() ?? rect
    const below = row.bottom + gap
    const above = row.top - gap - height
    tip.style.left = `${Math.max(gap, Math.min(rect.right, window.innerWidth - gap) - width)}px`
    tip.style.top = `${below + height <= window.innerHeight - gap ? below : Math.max(gap, above)}px`

    function dismiss(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      hide()
    }
    window.addEventListener('keydown', dismiss, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('keydown', dismiss, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [open])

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
        timer.current = setTimeout(() => setOpen(true), 200)
      }}
      onMouseLeave={hide}
      onFocus={() => {
        clearTimeout(timer.current)
        setOpen(true)
      }}
      onBlur={hide}
      onClick={(e) => {
        e.stopPropagation()
        setOpen(true)
      }}
    >
      <Icon aria-hidden="true" size={16} {...IP} />
      {level === 'lethal' && <Skull aria-hidden="true" size={16} {...IP} />}
      {open &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            ref={tooltip}
            className="fixed z-[100] origin-top-left pointer-events-none bg-bg-card border border-border rounded-md shadow-lg w-[290px] px-3 py-2 text-[12px] leading-snug text-text"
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
