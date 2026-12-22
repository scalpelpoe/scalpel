import { useCallback, useEffect, useRef, useState } from 'react'
import { CloseSmall, Copy, Star } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import type { RegexPreset } from '@shared/types'
import type { GeneratorKey } from './generator-types'
import { prettyHotkey } from '../../components/primitives/hotkey-utils'
import { needsChipBorder, textColorForBg } from '../../shared/regex-preset-colors'

const FADE = 16

interface SavedPresetsGridProps {
  /** All saved presets. The grid renders only the subset whose `generator` matches
   *  the active generator tab. */
  presets: RegexPreset[]
  /** Active generator tab. Presets with no generator are treated as 'maps'
   *  (legacy default before the per-game split). */
  generator: GeneratorKey
  loadPreset: (preset: RegexPreset) => void
  deletePreset: (id: string) => void
  /** Save a copy of the preset and open the copy for editing. */
  duplicatePreset: (preset: RegexPreset) => void
  toggleFavorite: (preset: RegexPreset) => void
  /** Returns a hotkey accelerator string if the preset has a bound macro, else undefined. */
  boundHotkeyFor: (preset: RegexPreset) => string | undefined
}

/** Wrapping grid of saved preset boxes. Newest-first, capped at ~3 rows then
 *  vertical scroll. Click loads, hover reveals duplicate and delete buttons.
 *  Color-tinted left accent border when a color is set. Shows hotkey badge when
 *  a binding exists. */
export function SavedPresetsGrid({
  presets,
  generator,
  loadPreset,
  deletePreset,
  duplicatePreset,
  toggleFavorite,
  boundHotkeyFor,
}: SavedPresetsGridProps): JSX.Element | null {
  const filtered = presets.filter((p) => (p.generator ?? 'maps') === generator)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [fadeTop, setFadeTop] = useState(false)
  const [fadeBottom, setFadeBottom] = useState(false)

  const updateFades = useCallback((): void => {
    const el = scrollRef.current
    if (!el) return
    setFadeTop(el.scrollTop > 1)
    setFadeBottom(el.scrollTop + el.clientHeight < el.scrollHeight - 1)
  }, [])

  // Measure after layout settles. A bare post-render call races flex/font
  // layout (overflow not yet known) so the fade was missing until first scroll;
  // an rAF + ResizeObserver catch the settled size, and the deps re-run it when
  // the list or active generator changes (tab switch with an equal row count).
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const raf = requestAnimationFrame(updateFades)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFades) : null
    ro?.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [filtered.length, generator, updateFades])

  // A new preset (a duplicate, say) lands first in the newest-first list, which
  // may be scrolled out of view; scroll up so the new box is visible.
  const prevCount = useRef(filtered.length)
  useEffect(() => {
    if (filtered.length > prevCount.current && scrollRef.current) scrollRef.current.scrollTop = 0
    prevCount.current = filtered.length
  }, [filtered.length])

  if (filtered.length === 0) return null

  const reversed = [...filtered].reverse()

  // Mask the edges that have content scrolled out of view so rows fade away
  // cleanly instead of clipping hard against the container.
  const topStop = fadeTop ? `transparent 0, black ${FADE}px` : 'black 0'
  const bottomStop = fadeBottom ? `black calc(100% - ${FADE}px), transparent 100%` : 'black 100%'
  const maskImage = fadeTop || fadeBottom ? `linear-gradient(to bottom, ${topStop}, ${bottomStop})` : 'none'

  return (
    <div className="border-b border-border bg-bg-card py-2">
      <span className="text-[9px] text-text-dim font-semibold uppercase tracking-wider ml-3 mb-1 block">
        {m.regex_saved_grid_heading()}
      </span>
      <div
        ref={scrollRef}
        onScroll={updateFades}
        className="flex flex-wrap gap-2 overflow-y-auto px-3 pb-2"
        style={{ maxHeight: 3 * 30 + 2 * 8, maskImage, WebkitMaskImage: maskImage }}
      >
        {reversed.map((p) => {
          const hotkey = boundHotkeyFor(p)
          const tinted = !!p.color
          const starLabel = p.favorite ? m.regex_preset_unfavorite() : m.regex_preset_favorite()
          return (
            <div
              key={p.id}
              role="button"
              tabIndex={0}
              className={`rounded cursor-pointer relative group flex items-center gap-1 pl-1 pr-[40px] py-[5px] overflow-hidden ${tinted ? '' : 'bg-black/20 hover:bg-black/30 text-text'}${tinted && needsChipBorder(p.color as string) ? ' border border-white/20' : ''}`}
              style={{
                minWidth: 80,
                maxWidth: 225,
                background: p.color,
                color: tinted ? textColorForBg(p.color as string) : undefined,
              }}
              onClick={() => loadPreset(p)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  loadPreset(p)
                }
              }}
            >
              <button
                type="button"
                title={starLabel}
                aria-label={starLabel}
                aria-pressed={!!p.favorite}
                className="flex shrink-0 items-center justify-center rounded p-[3px] opacity-60 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-current aria-pressed:opacity-100"
                style={{
                  background: 'transparent',
                  color: tinted ? 'inherit' : p.favorite ? 'var(--accent)' : 'var(--text)',
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleFavorite(p)
                }}
              >
                <Star size={13} theme={p.favorite ? 'filled' : 'outline'} fill="currentColor" />
              </button>
              <span className="text-[11px] font-semibold truncate min-w-0" title={p.name}>
                {p.name?.trim() || `Preset ${p.id.slice(0, 6)}`}
              </span>
              {hotkey && <span className="text-[9px] opacity-70 shrink-0">{prettyHotkey(hotkey)}</span>}
              {/* Duplicate - left of delete, revealed on hover. */}
              <button
                className="absolute top-1/2 -translate-y-1/2 right-[22px] opacity-0 group-hover:opacity-100 transition-opacity hover:text-accent bg-black/25 rounded-full border-none cursor-pointer p-[3px] flex items-center justify-center"
                style={{ color: 'inherit' }}
                onClick={(e) => {
                  e.stopPropagation()
                  duplicatePreset(p)
                }}
                tabIndex={-1}
                aria-label={m.regex_preset_duplicate_aria()}
                title={m.regex_preset_duplicate_title()}
              >
                <Copy size={10} theme="outline" fill="currentColor" />
              </button>
              {/* Delete - sits at the right edge, revealed on hover. */}
              <button
                className="absolute top-1/2 -translate-y-1/2 right-[4px] opacity-0 group-hover:opacity-100 transition-opacity hover:text-[#ef5350] bg-black/25 rounded-full border-none cursor-pointer p-[2px] flex items-center justify-center"
                style={{ color: 'inherit' }}
                onClick={(e) => {
                  e.stopPropagation()
                  deletePreset(p.id)
                }}
                tabIndex={-1}
                aria-label={m.regex_preset_delete_aria()}
              >
                <CloseSmall size={12} theme="outline" fill="currentColor" />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
