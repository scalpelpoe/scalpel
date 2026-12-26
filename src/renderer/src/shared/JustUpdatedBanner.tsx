import { m } from '@shared/paraglide/messages.js'

/** Green post-update confirmation. */
export function JustUpdatedBanner({ version }: { version: string }): JSX.Element {
  return (
    <div className="flex items-center justify-center px-3.5 py-1.5 text-[11px] shrink-0 bg-[color:color-mix(in_srgb,var(--match)_20%,transparent)]">
      <span className="text-text font-semibold">{m.banner_updated_to({ version })}</span>
    </div>
  )
}
