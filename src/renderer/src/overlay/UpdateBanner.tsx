import type { NodePlatform } from '@shared/contracts/settings'
import type { OverlayData } from '@shared/types'
import { UpdateAvailableBanner, JustUpdatedBanner, BrickedReleaseBanner } from '../shared/update-banners'
import { m } from '@shared/paraglide/messages.js'

interface UpdateBannerProps {
  platform: NodePlatform | undefined
  updateVersion: string | null
  requiresInstaller: boolean
  updateProgress: number | null
  updateReady: boolean
  justUpdated: string | null
  needsElevation: boolean
  brickedRelease: { version: string; message: string | null } | null
  view: string
  overlayData: OverlayData | null
  priceCheckData: unknown
  onSaveAndInstall: (state: { view: string; overlayData: OverlayData | null; priceCheckData: unknown }) => void
  onDownloadUpdate: () => void
}

export function UpdateBanner({
  platform,
  updateVersion,
  requiresInstaller,
  updateProgress,
  updateReady,
  justUpdated,
  needsElevation,
  brickedRelease,
  view,
  overlayData,
  priceCheckData,
  onSaveAndInstall,
  onDownloadUpdate,
}: UpdateBannerProps): JSX.Element {
  return (
    <>
      {/* Update banner -- suppressed when a bricked-release advisory is active, since
          auto-update is the mechanism we're telling the user can't work for them. */}
      {updateVersion && !brickedRelease && (
        <UpdateAvailableBanner
          platform={platform}
          version={updateVersion}
          requiresInstaller={requiresInstaller}
          progress={updateProgress}
          ready={updateReady}
          onDownload={onDownloadUpdate}
          onRestart={() => onSaveAndInstall({ view, overlayData, priceCheckData })}
        />
      )}

      {justUpdated && <JustUpdatedBanner version={justUpdated} />}

      {needsElevation && (
        <div className="flex items-center justify-between px-3.5 py-1.5 text-[11px] shrink-0 gap-2 bg-[color:color-mix(in_srgb,var(--danger)_15%,transparent)]">
          <span className="font-semibold text-danger">{m.overlay_needs_elevation()}</span>
        </div>
      )}

      {brickedRelease && <BrickedReleaseBanner version={brickedRelease.version} message={brickedRelease.message} />}
    </>
  )
}
