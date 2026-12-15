import { Drag } from '@icon-park/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ReactSortable } from 'react-sortablejs'
import { REGEX_REMOTE_GENERATORS } from '@shared/regex-remote-generators'
import type { RegexPreset, RuntimeSettings } from '@shared/types'
import { Chrome } from '../secondary-overlay/Chrome'
import { needsChipBorder, textColorForBg } from '../shared/regex-preset-colors'
import { getOverlayState } from '../shared/platform/api/overlay'
import { getSettings } from '../shared/platform/api/settings'
import {
  closeRegexRemote,
  getRegexPresets,
  onRegexPresetsChanged,
  onRegexRemoteMountChanged,
  regexRemoteApply,
  regexRemoteContentHeight,
  regexRemoteHandFocus,
  regexRemoteMountState,
  reorderRegexPresets,
} from '../shared/platform/api/regex'
import { applyGroupOrder, generatorOf } from './preset-order'
import { m } from '@shared/paraglide/messages.js'

export function RegexRemote({ generator }: { generator: string }): JSX.Element {
  const [version, setVersion] = useState<1 | 2>(1)
  const [presets, setPresets] = useState<RegexPreset[]>([])
  const [macros, setMacros] = useState<RuntimeSettings['appMacros']>([])
  const [mounted, setMounted] = useState(true)
  const draggingRef = useRef(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const lastHeightRef = useRef<number | null>(null)

  useEffect(() => {
    void getSettings().then((s) => setMacros(s.appMacros ?? []))
  }, [])

  useEffect(() => {
    const load = (): void => {
      void getRegexPresets().then(setPresets)
      // A game switch also fires presets-changed; the label set depends on it.
      void getOverlayState().then((s) => {
        if (s.poeVersion === 1 || s.poeVersion === 2) setVersion(s.poeVersion)
      })
    }
    load()
    return onRegexPresetsChanged(load)
  }, [])

  useEffect(() => {
    void regexRemoteMountState().then(setMounted)
    return onRegexRemoteMountChanged(setMounted)
  }, [])

  // Clicking the pad gives it OS focus; hand focus back to PoE when the cursor
  // leaves the window so the pad doesn't sit holding focus. Otherwise minimizing
  // or alt-tabbing PoE won't hide the pad (the PoE-blur hide bails while a
  // Scalpel window is focused), unlike the other secondary overlays.
  //
  // Suppressed mid-reorder: a drag that strays past the pad edge would
  // otherwise yank focus to the game and drop the row being dragged.
  useEffect(() => {
    const handBack = (): void => {
      if (!draggingRef.current) regexRemoteHandFocus()
    }
    document.addEventListener('mouseleave', handBack)
    return () => document.removeEventListener('mouseleave', handBack)
  }, [])

  const generatorLabels: Record<string, () => string> = {
    maps: () => m.regex_tab_maps(),
    vendor: () => m.regex_tab_vendor(),
    flasks: () => m.regex_tab_flasks(),
    items: () => m.regex_tab_items(),
    beasts: () => m.regex_tab_beasts(),
    waystones: () => m.regex_tab_waystones(),
    tablet: () => m.regex_tab_tablet(),
    relic: () => m.regex_tab_relic(),
    custom: () => m.regex_tab_custom(),
  }
  const label =
    generatorLabels[generator]?.() ??
    REGEX_REMOTE_GENERATORS[version].find((g) => g.key === generator)?.label ??
    generator
  const items = presets.filter((p) => generatorOf(p) === generator)

  // Report the pad's NATURAL height (header + list + body padding/border), not
  // the window-filling height: Chrome is h-screen and the body scrolls, so
  // measuring either would feed the size main just applied straight back. The
  // inner wrapper isn't stretched by the scroller, so its offsetHeight is the
  // list's intrinsic height. Main caps the window at 60% of the game height.
  useLayoutEffect(() => {
    const content = contentRef.current
    const body = bodyRef.current
    if (!content || !body) return
    const measure = (): void => {
      const root = body.parentElement
      const header = root?.firstElementChild as HTMLElement | null
      if (!root || !header || header === body) return
      const bs = getComputedStyle(body)
      const rs = getComputedStyle(root)
      const px =
        header.offsetHeight +
        content.offsetHeight +
        (Number.parseFloat(bs.paddingTop) || 0) +
        (Number.parseFloat(bs.paddingBottom) || 0) +
        (Number.parseFloat(rs.borderTopWidth) || 0) +
        (Number.parseFloat(rs.borderBottomWidth) || 0)
      const next = Math.ceil(px)
      if (next === lastHeightRef.current) return
      lastHeightRef.current = next
      regexRemoteContentHeight(next)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(content)
    return () => ro.disconnect()
  }, [])

  const boundHotkey = (id: string): string | undefined =>
    macros.find((m) => m.action === 'useSavedRegex' && m.presetId === id)?.hotkey

  /** Persist a drag within one generator group. ReactSortable also fires this
   *  on mount and after re-renders, so no-ops bail before the IPC - a write
   *  broadcasts presets-changed to every other window. */
  const onSort = (generatorKey: string, next: RegexPreset[]): void => {
    const nextIds = next.map((p) => p.id)
    const currentIds = presets.filter((p) => generatorOf(p) === generatorKey).map((p) => p.id)
    if (nextIds.join('|') === currentIds.join('|')) return
    const order = applyGroupOrder(presets, generatorKey, nextIds)
    const byId = new Map(presets.map((p) => [p.id, p]))
    // Optimistic: the main process broadcasts the change to the OTHER windows,
    // so the pad never gets an echo of its own write to reload from.
    setPresets(order.flatMap((id) => byId.get(id) ?? []))
    void reorderRegexPresets(order)
  }

  return (
    <Chrome title={label} onClose={() => closeRegexRemote()} flushLeft={mounted} hideLogo>
      <div ref={bodyRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2">
        <div ref={contentRef}>
          {items.length === 0 ? (
            <div className="p-1 text-text-dim text-[11px] leading-snug">{m.regex_remote_empty()}</div>
          ) : (
            <ReactSortable
              // Shallow copies: ReactSortable tags the items it is handed
              // (chosen/selected) and we don't want that landing in state.
              list={items.map((p) => ({ ...p }))}
              setList={(next) => onSort(generator, next)}
              onStart={() => {
                draggingRef.current = true
              }}
              onEnd={() => {
                draggingRef.current = false
              }}
              animation={150}
              handle=".regex-remote-grab"
              className="flex flex-col gap-1"
            >
              {items.map((p) => {
                const hk = boundHotkey(p.id)
                const tinted = !!p.color
                return (
                  <div
                    key={p.id}
                    className={`group flex items-center rounded overflow-hidden${tinted ? '' : ' text-text'}${tinted && needsChipBorder(p.color as string) ? ' border border-white/20' : ''}`}
                    style={{
                      background: p.color ?? 'rgba(255,255,255,0.08)',
                      color: tinted ? textColorForBg(p.color as string) : undefined,
                    }}
                  >
                    {/* Width is reserved even while hidden so revealing the
                        grip on hover doesn't shift the label. */}
                    <span
                      className="regex-remote-grab cursor-grab shrink-0 w-[14px] flex items-center justify-center self-stretch opacity-0 group-hover:opacity-100 transition-opacity"
                      title={m.regex_remote_drag_title()}
                      data-testid={`grab-${p.id}`}
                    >
                      <Drag size={10} theme="outline" fill="currentColor" />
                    </span>
                    <button
                      onClick={() => regexRemoteApply(p.id)}
                      className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left pl-1 pr-2 py-[6px] text-[11px] font-medium cursor-pointer border-none text-inherit"
                      // The chip's tint lives on the wrapper now, so this
                      // button must stay see-through. It has to be inline:
                      // styles.css's `button:hover`/`:active` grey overlay
                      // outranks a Tailwind bg-transparent class and would
                      // wash the preset colour out on hover (same reason
                      // button.bg-accent:hover exists over there).
                      style={{ background: 'transparent' }}
                    >
                      <span className="truncate">{p.name || m.regex_remote_untitled()}</span>
                      {hk && <span className="text-[9px] opacity-70 shrink-0">{hk}</span>}
                    </button>
                  </div>
                )
              })}
            </ReactSortable>
          )}
        </div>
      </div>
    </Chrome>
  )
}
