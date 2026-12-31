import { Toggle } from '../Toggle'

/** The app's toggle on its own, usable from the keyboard. `label` names what it sets. `dimmed` marks a state
 *  that nobody chose, with `title` to say so. */
export function ToggleSwitch({
  label,
  checked,
  dimmed = false,
  title,
  onChange,
}: {
  label: string
  checked: boolean
  dimmed?: boolean
  title?: string
  onChange: (next: boolean) => void
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      className={`shrink-0 !p-0 !bg-transparent !rounded-lg border-none cursor-pointer focus-visible:ring-2 focus-visible:ring-accent ${
        dimmed ? 'opacity-45 hover:opacity-80' : ''
      }`}
      onClick={() => onChange(!checked)}
    >
      {/* The click bubbles up to the button. */}
      <Toggle checked={checked} onChange={() => {}} />
    </button>
  )
}
