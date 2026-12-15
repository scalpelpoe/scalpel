import type { NodePlatform } from '@shared/contracts/settings'
import { ErrorBanner } from './ErrorBanner'
import { m } from '@shared/paraglide/messages.js'

export function LinuxDisclaimerBanner({ platform }: { platform: NodePlatform | undefined }): JSX.Element | null {
  if (platform !== 'linux') return null
  return <ErrorBanner tone="warn" inline message={m.linux_disclaimer()} />
}
