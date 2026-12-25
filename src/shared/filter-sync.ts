/** Where an online filter sync stands. Every phase but `idle` means the online
 *  filter was selected in game and the local copy still has to be selected again.
 *  - `syncing`: waiting for the game to download the online filter
 *  - `ready`: a newer version is downloaded, waiting for the user to apply it
 *  - `current`: the download matches what the local copy is based on
 *  - `failed`: the download failed or never finished
 *  - `applied`: the local copy is updated, but the game was not switched back */
export type FilterSyncPhase = 'idle' | 'syncing' | 'ready' | 'current' | 'failed' | 'applied'

export interface FilterSyncStatus {
  /** False when the active filter is a local copy whose online filter is unknown. */
  hasOnlineSource: boolean
  updateAvailable: boolean
  phase: FilterSyncPhase
}
