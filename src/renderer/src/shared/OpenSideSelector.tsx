import type { AppSettings } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'

/** Which screen edge the overlay mounts on at scan time. Shared by the View
 *  settings tab and the onboarding Preferences step. */
export function OpenSideSelector({
  value,
  onChange,
}: {
  value: AppSettings['openSide'] | undefined
  onChange: (value: AppSettings['openSide']) => void
}): JSX.Element {
  return (
    <div className="flex flex-wrap gap-1.5 mt-[6px]">
      {(
        [
          ['both', m.settings_side_both()],
          ['right', m.settings_side_right()],
          ['left', m.settings_side_left()],
        ] as const
      ).map(([option, label]) => (
        <button
          key={option}
          onClick={() => onChange(option)}
          aria-pressed={(value ?? 'both') === option}
          className="text-[11px] px-3 py-1.5 text-text-dim aria-pressed:bg-accent aria-pressed:text-bg-solid"
        >
          {label}
        </button>
      ))}
    </div>
  )
}
