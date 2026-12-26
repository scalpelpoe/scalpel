import { type RefObject, useLayoutEffect, useState } from 'react'

const GAP = 4

/** `inline`: the chip fits after the text. `over`: it sits at the end of the text's last line instead of taking
 *  a line of its own. `covers`: in that spot it also hides some of the text. `width` is the chip's own width. */
export interface ChipFit {
  over: boolean
  covers: boolean
  width: number
}

const INLINE: ChipFit = { over: false, covers: false, width: 0 }

/** Whether the tier chip fits beside a stat's text. Re-measures when `content` or the row's width changes. */
export function useChipFit(
  label: RefObject<HTMLElement>,
  text: RefObject<HTMLElement>,
  chip: RefObject<HTMLElement>,
  content: string,
): ChipFit {
  const [fit, setFit] = useState(INLINE)
  useLayoutEffect(() => {
    const measure = (): void => {
      if (!label.current || !text.current || !chip.current) return
      const { style } = text.current
      const width = chip.current.offsetWidth
      if (!width) {
        setFit(INLINE)
        return
      }
      // The text's width on a single line, whatever it is wrapped to now.
      const before = [style.whiteSpace, style.flex]
      style.whiteSpace = 'nowrap'
      style.flex = 'none'
      const natural = text.current.offsetWidth
      ;[style.whiteSpace, style.flex] = before

      const box = getComputedStyle(label.current)
      const room = label.current.clientWidth - (Number.parseFloat(box.paddingLeft) || 0)
      // offsetWidth rounds, so leave a pixel for each of the two.
      const over = natural + GAP + width + 2 > room
      // Where the last line of text ends, against where the chip starts. Both are in screen pixels.
      const range = document.createRange()
      range.selectNodeContents(text.current)
      const lines = over ? [...range.getClientRects()] : []
      const bottom = Math.max(...lines.map((r) => r.bottom))
      const end = Math.max(...lines.filter((r) => r.bottom > bottom - 4).map((r) => r.right))
      const covers = over && end > chip.current.getBoundingClientRect().left
      setFit((prev) =>
        prev.over === over && prev.covers === covers && prev.width === width ? prev : { over, covers, width },
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !label.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(label.current)
    // Non-scrubbable chips become measurable when CSS reveals them on row hover.
    if (chip.current) observer.observe(chip.current)
    return () => observer.disconnect()
    // `fit.over` moves the chip, which decides `covers`.
  }, [content, fit.over])
  return fit
}
