import dustIcon from '../../assets/currency/thaumaturgic-dust.png'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { usePoeVersion } from '../../shared/poe-version-context'
import { formatDust, formatThreshold } from './constants'
import { SLIDER_MAX, sliderToValue, valueToSlider } from './audit-split'
import type { AuditState } from './useAuditState'
import { m } from '@shared/paraglide/messages.js'

const GLOW =
  'absolute -left-[10px] top-1/2 -translate-y-1/2 w-[60px] h-[60px] object-contain opacity-40 pointer-events-none'
const GLOW_STYLE = { filter: 'blur(12px) saturate(2.5)' }

const modeLabel = { price: m.audit_mode_price, dust: m.audit_mode_dust, both: m.audit_mode_both }

export function FilterModeToggle({ state }: { state: AuditState }): JSX.Element | null {
  if (!state.hasDust) return null
  return (
    <div className="flex bg-black/30 rounded-full px-[3px] py-[2px] shrink-0 self-stretch items-center">
      {(['price', 'dust', 'both'] as const).map((mode) => {
        const on = state.mode === mode
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={on}
            style={on ? { background: 'var(--accent)' } : undefined}
            onClick={() => state.setMode(mode)}
            className={`text-[9px] font-bold uppercase px-2 py-1 rounded-full select-none transition-colors duration-200 leading-[1.2] ${on ? 'text-bg-solid' : 'bg-transparent text-text-dim'}`}
          >
            {modeLabel[mode]()}
          </button>
        )
      })}
    </div>
  )
}

interface SplitSliderProps {
  label: string
  value: number | null
  range: { min: number; max: number }
  /** Slider value as text, without the unit. */
  text: string
  /** Fill colour of the travelled part of the track. */
  fill: string
  icon: JSX.Element
  glow: JSX.Element
  onChange: (value: number | null) => void
}

function SplitSlider({ label, value, range, text, fill, icon, glow, onChange }: SplitSliderProps): JSX.Element {
  const pos = valueToSlider(value, range.min, range.max)
  return (
    <div className="flex-1 min-w-0 flex items-center gap-[6px] bg-black/30 rounded-full pl-[6px] pr-[10px] py-1 relative overflow-hidden">
      {glow}
      {icon}
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={0}
        max={SLIDER_MAX}
        step={1}
        value={pos}
        onChange={(e) => onChange(sliderToValue(Number(e.target.value), range.min, range.max))}
        className="flex-1 min-w-0 h-1 rounded-sm relative"
        style={{
          background: `linear-gradient(to right, ${fill} ${pos / 10}%, rgba(255,255,255,0.12) ${pos / 10}%)`,
        }}
      />
      <span
        className={`text-[11px] font-mono font-semibold shrink-0 min-w-[32px] text-right relative ${value === null ? 'text-text-dim' : 'text-accent'}`}
      >
        {text}
      </span>
    </div>
  )
}

export function PriceSlider({ state }: { state: AuditState }): JSX.Element {
  const baseline = usePoeVersion() === 2 ? 'exalted' : 'chaos'
  const value = state.split.price
  const shown = value === null ? null : formatThreshold(value, state.divineRate, state.mirrorRate, baseline)
  const suffix = { chaos: 'c', exalted: 'ex', divine: 'd', mirror: 'm' }[shown?.currency ?? baseline]
  return (
    <SplitSlider
      label={m.audit_mode_price()}
      value={value}
      range={state.priceRange}
      text={shown ? `${shown.text}${suffix}` : m.common_off()}
      fill="color-mix(in srgb, var(--accent) 55%, transparent)"
      glow={<CurrencyIcon name={baseline} className={GLOW} style={GLOW_STYLE} />}
      icon={<CurrencyIcon name={shown?.currency ?? baseline} className="w-3.5 h-3.5 shrink-0 relative" />}
      onChange={(price) => state.setSplit({ price })}
    />
  )
}

export function DustSlider({ state }: { state: AuditState }): JSX.Element {
  const value = state.split.dust
  return (
    <SplitSlider
      label={m.audit_mode_dust()}
      value={value}
      range={state.dustRange}
      text={value === null ? m.common_off() : formatDust(value)}
      // Dust's own blue, sampled from its icon.
      fill="rgba(110,120,190,0.6)"
      glow={<img src={dustIcon} alt="" className={GLOW} style={GLOW_STYLE} />}
      icon={<img src={dustIcon} alt="" className="w-3.5 h-3.5 shrink-0 relative" />}
      onChange={(dust) => state.setSplit({ dust })}
    />
  )
}
