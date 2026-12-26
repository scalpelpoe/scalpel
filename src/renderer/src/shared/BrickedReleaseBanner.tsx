import { GITHUB_RELEASES_PAGE } from '@shared/endpoints'
import { m } from '@shared/paraglide/messages.js'

/** Red "version bricked, fresh install required" advisory. */
export function BrickedReleaseBanner({ version, message }: { version: string; message: string | null }): JSX.Element {
  return (
    <div className="flex items-center justify-between px-3.5 py-1.5 text-[11px] shrink-0 gap-2 bg-[color:color-mix(in_srgb,var(--danger)_15%,transparent)]">
      <span className="font-semibold text-danger">{message ?? m.banner_bricked({ version })}</span>
      <button
        onClick={() => window.api.openExternal(GITHUB_RELEASES_PAGE)}
        className="px-3 py-1 text-[11px] font-semibold bg-danger text-white border-none rounded cursor-pointer shrink-0"
      >
        {m.common_download()}
      </button>
    </div>
  )
}
