import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Down } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { PRESET_COLORS } from '../../shared/regex-preset-colors'

/** Compact color field for the save panel: a dropdown-styled trigger showing
 *  the current swatch plus a chevron, with the swatch menu rendered through a
 *  portal so it is never clipped by the panel's overflow. */
export function PresetColorPicker({
  value,
  onChange,
}: {
  value: string | undefined
  onChange: (color: string | undefined) => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  // Anchor the menu's right edge to the trigger's right edge (paired with a
  // -translate-x-full on the menu) so it never spills off the panel's right side.
  const menuPos = (): { left: number; top: number } => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return { left: 0, top: 0 }
    return { left: rect.right, top: rect.bottom + 4 }
  }

  const pick = (color: string | undefined): void => {
    onChange(color)
    setOpen(false)
  }

  return (
    <>
      <button
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        title={m.regex_color_picker_title()}
        className="setting-box shrink-0 cursor-pointer h-[34px] box-border flex items-center gap-[6px] px-2"
        style={{ width: 56 }}
      >
        <span
          className="w-[14px] h-[14px] rounded-full border border-white/25 shrink-0"
          style={{ background: value ?? 'transparent' }}
        />
        <Down size={12} theme="outline" fill="currentColor" className="text-text-dim" />
      </button>
      {open &&
        (() => {
          const pos = menuPos()
          return createPortal(
            <>
              <div className="fixed inset-0 z-[9998]" onClick={() => setOpen(false)} />
              {/* Portaled to body, so the overlay's panel-rect poll doesn't see it via the
                  wrapper -- self-tag (same hook ContextMenu uses) or every swatch hanging
                  past the panel's bottom edge is click-through to the game. Short tabs
                  (Custom) hit this; taller ones only worked because the menu fit inside. */}
              <div
                data-context-menu=""
                className="fixed -translate-x-full z-[9999] bg-bg-card border border-border rounded-md p-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.5)] flex flex-col gap-1 w-max"
                style={{ left: pos.left, top: pos.top }}
              >
                <div className="grid grid-cols-7 gap-1">
                  {PRESET_COLORS.map((c) => {
                    const selected = value?.toLowerCase() === c.value.toLowerCase()
                    return (
                      <button
                        key={c.value}
                        onClick={() => pick(c.value)}
                        title={c.name}
                        aria-label={c.name}
                        className={`w-[18px] h-[18px] rounded-full cursor-pointer p-0 border border-white/25 ${selected ? 'ring-2 ring-white ring-offset-1 ring-offset-bg-card' : ''}`}
                        style={{ background: c.value }}
                      />
                    )
                  })}
                </div>
                <button
                  onClick={() => pick(undefined)}
                  className="flex items-center gap-2 text-[10px] text-text-dim hover:text-text cursor-pointer px-1 py-[3px] rounded hover:bg-white/5 bg-transparent border-none"
                >
                  <span className="w-[14px] h-[14px] rounded-full border border-white/30 shrink-0" />
                  {m.regex_color_none()}
                </button>
                <label className="flex items-center gap-2 text-[10px] text-text-dim px-1 py-[3px]">
                  <input
                    type="color"
                    aria-label={m.regex_color_custom_aria()}
                    value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'}
                    onChange={(e) => onChange(e.target.value)}
                    className="w-[18px] h-[18px] p-0 border-none bg-transparent cursor-pointer"
                  />
                  {m.common_custom()}
                </label>
              </div>
            </>,
            document.body,
          )
        })()}
    </>
  )
}
