import { useWhiteboardStore } from '../state/store'
import { IconShape } from './icons'
import type { ShapeElement } from '@shared/whiteboard-types'
import { m } from '@shared/paraglide/messages.js'

const VARIANTS: Array<{ value: ShapeElement['shape']; label: () => string }> = [
  { value: 'rect', label: () => m.wb_shape_rect() },
  { value: 'ellipse', label: () => m.wb_shape_ellipse() },
  { value: 'triangle', label: () => m.wb_shape_triangle() },
  { value: 'line', label: () => m.wb_shape_line() },
  { value: 'arrow', label: () => m.wb_shape_arrow() },
]

export function ShapeVariantPicker(): JSX.Element {
  const variant = useWhiteboardStore((s) => s.shapeVariant)
  const setVariant = useWhiteboardStore((s) => s.setShapeVariant)
  return (
    <div className="flex gap-1 items-center px-1">
      {VARIANTS.map((v) => {
        const active = v.value === variant
        return (
          <button
            key={v.value}
            type="button"
            className={[
              'btn-ghost btn-bounce w-9 h-9 flex items-center justify-center',
              active ? 'text-text' : 'text-text-dim',
            ].join(' ')}
            onClick={() => setVariant(v.value)}
            title={v.label()}
            aria-pressed={active}
          >
            <IconShape variant={v.value} />
          </button>
        )
      })}
    </div>
  )
}
