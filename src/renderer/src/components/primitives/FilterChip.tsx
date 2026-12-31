interface FilterChipProps {
  label: React.ReactNode
  /** Binary mode: chip is on/off. Required when `state` is not provided. */
  active?: boolean
  /** Ternary/minmax mode: 'yes' | 'no' | 'min' | 'max' | undefined (= any).
   *  When provided, the chip cycles through states on click and renders a badge. */
  state?: 'yes' | 'no' | 'min' | 'max' | undefined
  onClick?: () => void
  onChange?: (next: 'yes' | 'no' | 'min' | 'max' | undefined) => void
  color?: string
  icon?: string
  /** A small dimmed glyph before the label. */
  marker?: React.ReactNode
  /** Controls cycle behavior and badge labels. Defaults to 'yesno'. */
  mode?: 'yesno' | 'minmax'
  /** Render the inactive state with the prominent "action button" look (subtle
   *  white fill, transparent border, full opacity, accent text) instead of the
   *  dim default. Used for the regex-tool Search/Save/Load action chips so they
   *  read as available rather than disabled. Does not affect the active state. */
  solidInactive?: boolean
  /** Compact price-check layout with the current state inside the button. */
  compact?: boolean
  /** Greyed-out, non-interactive state (e.g. Load when there is nothing to load).
   *  Takes precedence over active/solidInactive and swallows clicks. */
  disabled?: boolean
  /** Keeps the normal active/inactive look but swallows clicks and shows a default cursor. */
  readOnly?: boolean
  /** Hover text explaining what the chip does. */
  title?: string
}

const TERNARY_GREEN = '#5ba85b'
const TERNARY_RED = '#c95a4f'

function nextTernary(
  current: 'yes' | 'no' | 'min' | 'max' | undefined,
  mode: 'yesno' | 'minmax',
): 'yes' | 'no' | 'min' | 'max' | undefined {
  if (mode === 'minmax') {
    if (current === undefined) return 'min'
    if (current === 'min') return 'max'
    return undefined
  }
  // yesno cycle
  if (current === undefined) return 'yes'
  if (current === 'yes') return 'no'
  return undefined
}

function badgeLabel(state: 'yes' | 'no' | 'min' | 'max', mode: 'yesno' | 'minmax'): string {
  if (mode === 'minmax') return state === 'min' ? 'Min' : 'Max'
  return state === 'yes' ? 'Yes' : 'No'
}

export function FilterChip({
  label,
  active,
  state,
  onClick,
  onChange,
  color = 'var(--accent)',
  icon,
  marker,
  mode = 'yesno',
  solidInactive = false,
  compact = false,
  disabled = false,
  readOnly = false,
  title,
}: FilterChipProps): JSX.Element {
  // Ternary/minmax mode is enabled when an `onChange` handler is provided -- this lets
  // us distinguish "ternary chip with current state = any" from "binary chip"
  // even though both can have undefined visual state.
  const ternary = onChange != null

  // For yesno mode: green for yes, red for no. For minmax mode: accent color
  // for both min and max (the badge label is the discriminator).
  const ternaryColor =
    mode === 'minmax' ? color : state === 'yes' ? TERNARY_GREEN : state === 'no' ? TERNARY_RED : color
  const effectiveColor = ternary ? ternaryColor : color
  const effectiveActive = ternary ? state !== undefined : !!active
  // Compact chips have no outline, so a stronger fill carries the active state.
  const fill = compact ? { accent: 20, alpha: '33' } : { accent: 13, alpha: '22' }
  const isAccent = effectiveColor === 'var(--accent)'

  const handleClick = (): void => {
    if (disabled || readOnly) return
    if (ternary) onChange?.(nextTernary(state, mode))
    else onClick?.()
  }

  // A real button so the chip is reachable with Tab and works with Enter/Space. The
  // inline colours win over the global button background/hover rules; leading-[1.5]
  // undoes the global button line-height so chips keep their height; the ring is the
  // focus indicator the global `outline: none` removes. Only on/off chips carry
  // aria-pressed: ternary chips announce their state through the visible Yes/No/Min/Max
  // badge, and a chip without `active` (e.g. Start New) is an action, not a toggle.
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      aria-pressed={ternary || active === undefined ? undefined : active}
      aria-disabled={readOnly || undefined}
      title={title}
      className={`flex items-center gap-1 cursor-pointer text-[11px] leading-[1.5] font-semibold select-none relative overflow-visible focus-visible:ring-2 focus-visible:ring-accent ${compact ? 'min-h-6 px-2 py-0.5 rounded-md hover:brightness-125' : 'px-[10px] py-1 rounded-full'}`}
      style={{
        cursor: disabled || readOnly ? 'default' : undefined,
        background: disabled
          ? 'rgba(0,0,0,0.25)'
          : effectiveActive
            ? isAccent
              ? `color-mix(in srgb, var(--accent) ${fill.accent}%, transparent)`
              : `${effectiveColor}${fill.alpha}`
            : solidInactive
              ? 'rgba(255,255,255,0.08)'
              : 'rgba(0,0,0,0.25)',
        border: compact
          ? 'none'
          : disabled
            ? '2px solid var(--border)'
            : effectiveActive
              ? isAccent
                ? '2px solid color-mix(in srgb, var(--accent) 40%, transparent)'
                : `2px solid ${effectiveColor}66`
              : solidInactive
                ? '2px solid transparent'
                : '2px solid var(--border)',
        opacity: disabled ? 0.35 : 1,
        color: disabled
          ? 'var(--text-dim)'
          : effectiveActive
            ? compact && ternary && mode === 'yesno'
              ? 'var(--text)'
              : effectiveColor
            : solidInactive
              ? 'var(--accent)'
              : 'var(--text-dim)',
      }}
    >
      {icon && effectiveActive && (
        <img
          src={icon}
          alt=""
          className="absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ width: 28, height: 28, objectFit: 'contain', filter: 'blur(6px) saturate(3)', opacity: 0.5 }}
        />
      )}
      {icon && <img src={icon} alt="" className="relative -ml-[3px]" style={{ width: 14, height: 14 }} />}
      {/* Compact badges sit inline, so they share the label's text baseline. */}
      <span className={compact ? 'relative flex items-baseline gap-1' : 'contents'}>
        <span className="relative flex items-center gap-1">
          {marker && <span className="flex self-center opacity-60">{marker}</span>}
          {label}
        </span>
        {ternary && state && (
          <span
            className={
              compact
                ? 'px-1 rounded text-[10px] font-bold leading-[15px]'
                : 'absolute -top-1.5 -right-1.5 px-1 rounded-full text-[8px] font-bold leading-[1.2] select-none'
            }
            style={{
              background: ternaryColor,
              color: '#0a0a0a',
              border: compact ? 'none' : '1px solid rgba(0,0,0,0.4)',
              minWidth: 16,
              textAlign: 'center',
            }}
          >
            {badgeLabel(state, mode)}
          </span>
        )}
      </span>
    </button>
  )
}
