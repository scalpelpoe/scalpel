import { type MouseEvent, useState } from 'react'
import { Plus } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { splitSizes } from './split-sizes'

interface Props {
  min: number
  max: number
  /** Stack size of the item in hand. */
  held: number
  /** Says what the button does, where the line has room for it. */
  hint?: string
  onSplit: (size: number) => void
}

/** The part of the slider line over one range. Pointing at it shows where a new
 *  boundary would go, and clicking puts it there. */
export function SplitTrack({ min, max, held, hint, onSplit }: Props): JSX.Element | null {
  const sizes = splitSizes(min, max, held)
  const [at, setAt] = useState<number | null>(null)
  if (sizes.length === 0) return null

  const sizeAt = (part: number): number => sizes[Math.min(sizes.length - 1, Math.floor(part * sizes.length))]
  const partOf = (e: MouseEvent<HTMLElement>): number => {
    const box = e.currentTarget.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
  }
  const size = sizeAt(at ?? 0.5)
  const label = m.filter_stack_split({ size })

  const look =
    at !== null
      ? 'h-[22px] w-11 font-mono font-semibold text-[12px] leading-none text-accent border-border shadow-[0_3px_10px_rgba(0,0,0,0.65)]'
      : hint
        ? 'h-[22px] gap-1.5 pl-2 pr-2.5 font-semibold text-[11px] leading-none whitespace-nowrap text-accent border-border group-focus-visible:border-accent'
        : 'w-[18px] h-[18px] text-text-dim border-border group-focus-visible:text-accent group-focus-visible:border-accent'

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerMove={(e) => setAt(partOf(e))}
      onPointerLeave={() => setAt(null)}
      // A key press has no position, and `detail` is 0 for one.
      onClick={(e) => onSplit(e.detail === 0 ? size : sizeAt(partOf(e)))}
      className="group absolute inset-x-0 top-0 h-[30px]"
      style={{ background: 'transparent', padding: 0 }}
    >
      <span
        className={`absolute top-[17px] -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full bg-bg-solid border pointer-events-none ${look}`}
        style={{ left: at === null ? '50%' : `clamp(22px, ${at * 100}%, calc(100% - 22px))` }}
      >
        {at === null ? (
          <>
            <Plus size={10} theme="outline" fill="currentColor" strokeWidth={6} className="flex" />
            {hint && <span>{hint}</span>}
          </>
        ) : (
          // Nudged like the range chips, whose digits also sit high.
          <span className="relative top-[0.5px]">{size}+</span>
        )}
      </span>
    </button>
  )
}
