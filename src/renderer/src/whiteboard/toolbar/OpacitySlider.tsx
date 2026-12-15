import { useWhiteboardStore } from '../state/store'
import { m } from '@shared/paraglide/messages.js'

export function OpacitySlider(): JSX.Element {
  const opacity = useWhiteboardStore((s) => s.drawingsOpacity)
  const setOpacity = useWhiteboardStore((s) => s.setDrawingsOpacity)
  const pct = Math.round(opacity * 100)
  return (
    <input
      type="range"
      min={20}
      max={100}
      step={5}
      value={pct}
      onChange={(e) => setOpacity(Number(e.currentTarget.value) / 100)}
      className="accent-accent w-32"
      aria-label={m.wb_opacity_aria({ pct })}
      title={`${pct}%`}
    />
  )
}
