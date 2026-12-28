import { MOD_POOLS_BASE_URL, MOD_POOLS_MANIFEST_URL } from '@shared/endpoints'
import { isItemRef, type ItemRef } from '../mod-pools/resolve'
import { MOD_POOLS_SCHEMA, type ModPools } from '../mod-pools/types'
import type { Game } from '../site/location'
import { createRemoteJson, isObj, type RemoteDeps, type RemoteJson } from './remote-json'

/** Shape-valid and of the version this build reads. */
function isModPools(v: unknown): v is ModPools {
  const isRecord = (x: unknown) => isObj(x) && !Array.isArray(x)
  return (
    isObj(v) &&
    v.schemaVersion === MOD_POOLS_SCHEMA &&
    [v.ids, v.unexplained, v.sets].every(Array.isArray) &&
    typeof v.unmatched === 'number' &&
    [v.bases, v.uniques, v.categories].every(isRecord)
  )
}

/** The mod pool files (PoE1: 2.5 MB), held by the background. A dev build passes the URLs of its packaged copy. */
export function createModPools(
  deps: RemoteDeps,
  urls = { manifest: MOD_POOLS_MANIFEST_URL, base: MOD_POOLS_BASE_URL },
): RemoteJson<ModPools> {
  return createRemoteJson({
    name: 'mod-pools',
    manifestUrl: urls.manifest,
    fileUrl: (game) => `${urls.base}mod-pools-${game}.json`,
    schemaVersion: MOD_POOLS_SCHEMA,
    isValid: isModPools,
    deps,
  })
}

// --- itemMods message ----------------------------------------------------------------

export interface ItemModsRequest {
  type: 'itemMods'
  game: Game
  item: ItemRef
}

/** Structural check of an untrusted message: the page picks the item. */
export function isItemModsRequest(m: unknown): m is ItemModsRequest {
  return isObj(m) && m.type === 'itemMods' && (m.game === 'poe1' || m.game === 'poe2') && isItemRef(m.item)
}
