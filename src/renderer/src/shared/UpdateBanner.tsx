import type { NodePlatform } from '@shared/contracts/settings'
import type { UpdateOverlayState } from '@shared/contracts/updates'
import { BrickedReleaseBanner } from './BrickedReleaseBanner'
import { JustUpdatedBanner } from './JustUpdatedBanner'
import { UpdateAvailableBanner } from './UpdateAvailableBanner'
import { useUpdateState } from './use-update-state'

export function UpdateBanner({
  platform,
  overlay,
}: {
  platform?: NodePlatform
  overlay?: UpdateOverlayState
}): JSX.Element | null {
  const { updateVersion, requiresInstaller, updateProgress, updateReady, installing, justUpdated, brickedRelease } =
    useUpdateState()
  if (brickedRelease) return <BrickedReleaseBanner {...brickedRelease} />
  if (justUpdated) return <JustUpdatedBanner version={justUpdated} />
  if (!updateVersion) return null
  return (
    <UpdateAvailableBanner
      platform={platform}
      version={updateVersion}
      requiresInstaller={requiresInstaller}
      progress={updateProgress}
      ready={updateReady}
      installing={installing}
      onDownload={() => window.api.downloadUpdate()}
      onRestart={() => window.api.installUpdate(overlay)}
    />
  )
}
