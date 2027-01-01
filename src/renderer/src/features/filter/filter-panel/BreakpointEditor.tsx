import { useState, useEffect } from 'react'
import { CloseSmall, Layers } from '@icon-park/react'
import type { StackSizeBreakpoint } from '@shared/types'
import { visColors } from './constants'
import { BoundaryControl } from './BoundaryControl'
import { SplitTrack } from './SplitTrack'
import { CollapsibleSection } from '@renderer/shared/CollapsibleSection'
import { IP } from '@renderer/shared/constants'
import { DismissibleTip } from '@renderer/shared/DismissibleTip'
import type { PendingThreshold } from './types'
import { m } from '@shared/paraglide/messages.js'

/** Apply a boundary change and push adjacent boundaries to avoid collisions */
export function applyBoundaryChange(boundaries: number[], index: number, newValue: number, minValue: number): number[] {
  const updated = [...boundaries]
  updated[index] = newValue

  // Push subsequent boundaries up if they collide
  for (let i = index + 1; i < updated.length; i++) {
    if (updated[i] <= updated[i - 1]) {
      updated[i] = updated[i - 1] + 1
    } else break
  }

  // Push preceding boundaries down if they collide
  for (let i = index - 1; i >= 0; i--) {
    if (updated[i] >= updated[i + 1]) {
      updated[i] = Math.max(minValue, updated[i + 1] - 1)
    } else break
  }

  return updated
}

interface BreakpointEditorProps {
  breakpoints: StackSizeBreakpoint[]
  selectedBpIndex: number | null
  onSelectBp: (index: number | null) => void
  onPendingChange: (pending: PendingThreshold | null) => void
  label: string
  thresholdType: PendingThreshold['type']
  suffix?: string
  startValue?: number
  minBoundary?: number
  /** Lets the player split a range in two, and remove the ranges they made. */
  split?: {
    held: number
    /** Largest stack of the item, when known. */
    max?: number
    onSplit: (range: number, size: number) => void
    canRemove: (range: number) => boolean
    onRemove: (range: number) => void
    /** Whether the card shows its slider while there is nothing to split yet. */
    startOpen?: boolean
    onToggle?: (open: boolean) => void
  }
}

export function BreakpointEditor({
  breakpoints,
  selectedBpIndex,
  onSelectBp,
  onPendingChange,
  label,
  thresholdType,
  suffix = '',
  startValue = 0,
  minBoundary = 1,
  split,
}: BreakpointEditorProps): JSX.Element {
  const origBoundaries = breakpoints.slice(1).map((bp) => bp.min)
  const [localBoundaries, setLocalBoundaries] = useState(origBoundaries)

  useEffect(() => {
    setLocalBoundaries(origBoundaries)
  }, [origBoundaries.join(',')])

  // A filter can already have a boundary the item never reaches. That one stays free to move.
  const top = localBoundaries.at(-1) ?? startValue
  const maxValue = split?.max !== undefined && top <= split.max ? split.max : Infinity

  const handleLocalChange = (boundaryIndex: number, newValue: number): void => {
    if (newValue < minBoundary) return
    const prevBoundary = boundaryIndex > 0 ? localBoundaries[boundaryIndex - 1] : startValue
    if (newValue <= prevBoundary) return
    // Reject moves that would cross the next boundary -- the cascade can't be persisted
    // (we only send one oldValue/newValue pair) so cross-boundary moves silently lose
    // their adjacent threshold's intent. Forcing every segment to keep width >= 1 also
    // preserves filterblade's tier groupings instead of collapsing them.
    const nextBoundary = boundaryIndex < localBoundaries.length - 1 ? localBoundaries[boundaryIndex + 1] : maxValue + 1
    if (newValue >= nextBoundary) return

    const updated = applyBoundaryChange(localBoundaries, boundaryIndex, newValue, minBoundary)
    setLocalBoundaries(updated)

    const oldValue = origBoundaries[boundaryIndex]
    if (newValue !== oldValue) {
      onPendingChange({ type: thresholdType, oldValue, newValue })
    } else {
      onPendingChange(null)
    }
  }

  const crowded = split && breakpoints.length > 3
  // Splitting works on the saved ranges, so an unsaved drag comes first.
  const canSplit = split && localBoundaries.join() === origBoundaries.join()

  // Nothing is tiered by stack size yet. The line has room to say what it does.
  const unsized = split && breakpoints.length < 2

  const slider = (
    <>
      <div className="relative">
        <div className="absolute left-0 right-0 top-[14px] h-[6px] flex rounded-[3px] overflow-hidden z-0">
          {breakpoints.map((bp, i) => {
            const vis = bp.activeMatch?.block.visibility ?? 'Hide'
            const color = visColors[vis] ?? 'var(--text-dim)'
            return <div key={i} className="flex-1 opacity-40" style={{ background: color }} />
          })}
        </div>

        <div className="flex items-start gap-0 relative z-[1]">
          {breakpoints.map((_bp, i) => {
            const isLast = i === breakpoints.length - 1
            const isSelected = selectedBpIndex === i || breakpoints.length === 1
            const localMin = i === 0 ? startValue : localBoundaries[i - 1]
            const localMax = isLast ? maxValue : localBoundaries[i] - 1
            const rangeLabel =
              localMax === Infinity
                ? `${localMin}${suffix}+`
                : localMin === localMax
                  ? `${localMin}${suffix}`
                  : `${localMin}-${localMax}${suffix}`

            return (
              <div key={i} className="contents">
                <div className={`flex-1 flex justify-center items-start pt-[37px] px-1 min-w-0 relative`}>
                  {canSplit && (
                    <SplitTrack
                      min={localMin}
                      max={Math.min(localMax, split.max ?? Infinity)}
                      held={split.held}
                      hint={unsized ? m.filter_stack_add() : undefined}
                      onSplit={(size) => split.onSplit(i, size)}
                    />
                  )}
                  <div
                    onMouseDown={(e) => {
                      e.preventDefault()
                      onSelectBp(i)
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected) e.currentTarget.style.background = 'rgba(0,0,0,0.35)'
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) e.currentTarget.style.background = 'rgba(0,0,0,0.25)'
                    }}
                    className={`relative flex items-center ${crowded ? 'px-1' : 'px-[10px]'} py-1 rounded cursor-pointer select-none transition-[background,box-shadow] duration-[120ms]`}
                    style={{
                      background: isSelected ? 'var(--accent)' : 'rgba(0,0,0,0.25)',
                      boxShadow: isSelected ? '0 1px 4px rgba(0,0,0,0.4)' : '0 1px 3px rgba(0,0,0,0.25)',
                    }}
                  >
                    {/* Digits sit high in this font's line box. The offset centers them. */}
                    <span
                      className={`${crowded ? 'text-[11px]' : 'text-[12px]'} font-semibold font-mono whitespace-nowrap leading-none block relative top-[0.5px]`}
                      style={{
                        color: isSelected ? 'var(--bg-solid)' : 'var(--text-dim)',
                      }}
                    >
                      {rangeLabel}
                    </span>
                    {isSelected && split?.canRemove(i) && (
                      <button
                        type="button"
                        aria-label={m.filter_stack_remove()}
                        title={m.filter_stack_remove()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => split.onRemove(i)}
                        className={`${crowded ? 'ml-[3px] -mr-[3px]' : 'ml-1 -mr-1.5'} text-bg-solid opacity-60 hover:opacity-100 focus-visible:opacity-100`}
                        style={{ background: 'transparent', padding: crowded ? '0 1px' : '0 2px' }}
                      >
                        <CloseSmall
                          size={crowded ? 10 : 12}
                          theme="outline"
                          fill="currentColor"
                          strokeWidth={5}
                          className="flex"
                        />
                      </button>
                    )}
                  </div>
                </div>

                {!isLast && (
                  <BoundaryControl
                    value={localBoundaries[i]}
                    min={i === 0 ? minBoundary : localBoundaries[i - 1] + 1}
                    max={i < localBoundaries.length - 1 ? localBoundaries[i + 1] - 1 : maxValue}
                    onChange={(val) => handleLocalChange(i, val)}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* The split slider goes without, so its card keeps one height as ranges come and go. */}
      {!split && (
        <div className="mt-2">
          <DismissibleTip id="filter-panel.threshold-segment">{m.filter_threshold_tip()}</DismissibleTip>
        </div>
      )}
    </>
  )

  // The same header as the Retier and Edit Tier cards around it.
  const cardTitle = (text: string): JSX.Element => (
    <span className="flex items-center gap-2 min-w-0">
      <Layers size={14} {...IP} className="text-accent" />
      <span className="section-title">{text}</span>
    </span>
  )

  // One row until it's wanted.
  if (unsized) {
    return (
      <div className="bg-bg-card rounded overflow-hidden">
        <CollapsibleSection
          title={cardTitle(m.filter_stack_open())}
          chevron="right"
          defaultOpen={split.startOpen}
          onToggle={split.onToggle}
          headerClassName="p-3 hover:bg-white/5"
        >
          <div className="px-3 pb-3">{slider}</div>
        </CollapsibleSection>
      </div>
    )
  }

  return (
    <div className={`px-3 ${split ? 'py-3' : 'py-[10px]'} bg-bg-card rounded`}>
      {split ? (
        <div className="mb-3">{cardTitle(label)}</div>
      ) : (
        <div className="text-[11px] text-text-dim mb-2">{label}</div>
      )}
      {slider}
    </div>
  )
}
