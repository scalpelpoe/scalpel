export interface UpdateState {
  updateVersion: string | null
  updateProgress: number | null
  requiresInstaller: boolean
  updateReady: boolean
  installing: boolean
  brickedRelease: { version: string; message: string | null } | null
}

export interface UpdateOverlayState {
  view: string
  overlayData: unknown
  priceCheckData: unknown
}

/** Only used for release advisories and the one-time handoff from Electron 32. */
export interface InstallManifest {
  version: string
  electronVersion: string
  bridge?: boolean
  continueTo?: string
  brickedReleases?: string[]
  brickedMessage?: string
}

export interface Manifest {
  ninjaLeagues: {
    poe1: Record<string, string>
    poe2: Record<string, string>
  }
  poe2NinjaCategories: Record<string, string>
}

export type AuthResult = { loggedIn: true; accountName: string } | { loggedIn: false }
