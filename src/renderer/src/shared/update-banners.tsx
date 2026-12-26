import type { NodePlatform } from '@shared/contracts/settings'
import { GITHUB_RELEASES_PAGE, GITHUB_REPO_URL } from '@shared/endpoints'
import { m } from '@shared/paraglide/messages.js'

/** Yellow "update available / downloading / ready" banner with inline progress fill. */
export function UpdateAvailableBanner({
  version,
  platform,
  requiresInstaller,
  progress,
  ready,
  onDownload,
  onRestart,
}: {
  version: string
  platform?: NodePlatform
  requiresInstaller?: boolean
  progress: number | null
  ready: boolean
  onDownload: () => void
  onRestart: () => void
}): JSX.Element {
  if (requiresInstaller || platform === 'darwin' || (platform === 'linux' && requiresInstaller !== false)) {
    const instructions =
      platform === 'linux'
        ? m.banner_update_linux_manual()
        : platform === 'darwin'
          ? m.banner_update_mac_manual()
          : m.banner_update_windows_manual()
    return (
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 text-[11px] shrink-0 bg-[rgba(255,183,77,0.24)]">
        <div className="text-text">
          <div className="font-semibold">{m.banner_update_available({ version })}</div>
          <div>{instructions}</div>
        </div>
        <button
          onClick={() => window.api.openExternal(`${GITHUB_REPO_URL}/releases/tag/v${encodeURIComponent(version)}`)}
          className="px-3 py-1 text-[11px] font-semibold bg-accent text-bg-solid border-none rounded cursor-pointer shrink-0"
        >
          {m.banner_view_release()}
        </button>
      </div>
    )
  }
  return (
    <div className="relative flex items-center justify-between px-3.5 py-2 text-[11px] overflow-hidden shrink-0 bg-[rgba(255,183,77,0.24)]">
      {(progress !== null || ready) && (
        <div
          className="absolute top-0 left-0 bottom-0 transition-all duration-300 ease-linear"
          style={{
            width: `${ready ? 100 : progress}%`,
            background: ready
              ? 'color-mix(in srgb, var(--match) 25%, transparent)'
              : 'color-mix(in srgb, var(--match) 15%, transparent)',
          }}
        />
      )}
      <span className="text-text font-semibold relative z-[1]">
        {ready
          ? m.banner_update_ready({ version })
          : progress !== null
            ? m.banner_downloading({ version, progress })
            : m.banner_update_available({ version })}
      </span>
      <div className="relative z-[1]">
        {ready ? (
          <button
            onClick={onRestart}
            className="px-3 py-1 text-[11px] font-semibold border-none rounded cursor-pointer bg-match text-white"
          >
            {m.common_restart()}
          </button>
        ) : progress === null ? (
          <button
            onClick={onDownload}
            className="px-3 py-1 text-[11px] font-semibold bg-accent text-bg-solid border-none rounded cursor-pointer"
          >
            {m.common_update()}
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** Green post-update confirmation. */
export function JustUpdatedBanner({ version }: { version: string }): JSX.Element {
  return (
    <div className="flex items-center justify-center px-3.5 py-1.5 text-[11px] shrink-0 bg-[color:color-mix(in_srgb,var(--match)_20%,transparent)]">
      <span className="text-text font-semibold">{m.banner_updated_to({ version })}</span>
    </div>
  )
}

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
