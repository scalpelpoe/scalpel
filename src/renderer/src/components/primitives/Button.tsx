import type { ReactNode, ButtonHTMLAttributes } from 'react'

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
type ButtonSize = 'sm' | 'md'

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Render an icon-only button. Children should be the icon element. */
  iconOnly?: boolean
  children?: ReactNode
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-bg-solid hover:opacity-90',
  secondary: 'bg-white/[0.08] hover:bg-bg-hover text-text',
  // Darkened so white text reads on it in every theme.
  danger:
    'bg-[color:color-mix(in_srgb,var(--danger)_75%,black)] hover:bg-[color:color-mix(in_srgb,var(--danger)_85%,black)] text-white',
  ghost: 'bg-transparent hover:bg-white/5 text-text-dim hover:text-text',
}

const SIZES: Record<ButtonSize, string> = {
  sm: 'text-[11px] px-2 py-1 rounded',
  md: 'text-xs px-3 py-1.5 rounded',
}

const ICON_SIZES: Record<ButtonSize, string> = {
  sm: 'w-5 h-5 rounded',
  md: 'w-7 h-7 rounded',
}

/** The Button look as a class string, for elements that are not a <button> (e.g. link buttons). */
export function buttonClassName({
  variant = 'secondary',
  size = 'md',
  iconOnly,
  disabled,
}: {
  variant?: ButtonVariant
  size?: ButtonSize
  iconOnly?: boolean
  disabled?: boolean
}): string {
  const sizeCls = iconOnly ? ICON_SIZES[size] : SIZES[size]
  return [
    'btn-bounce inline-flex items-center justify-center gap-1.5 transition-colors',
    VARIANTS[variant],
    sizeCls,
    disabled && 'opacity-50 cursor-not-allowed',
  ]
    .filter(Boolean)
    .join(' ')
}

export function Button({
  variant = 'secondary',
  size = 'md',
  iconOnly,
  disabled,
  children,
  ...rest
}: ButtonProps): JSX.Element {
  const className = buttonClassName({ variant, size, iconOnly, disabled })
  return (
    <button {...rest} disabled={disabled} className={className}>
      {children}
    </button>
  )
}
