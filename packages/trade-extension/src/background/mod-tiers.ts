import { MOD_TIERS_BASE_URL, MOD_TIERS_MANIFEST_URL } from '@shared/endpoints'
import { isItemRef, type ItemRef } from '../mod-pools/resolve'
import { MOD_TIERS_SCHEMA, type ModTiers } from '../mod-tiers/types'
import type { Game } from '../site/location'
import { createRemoteJson, isObj, type RemoteDeps, type RemoteJson } from './remote-json'

/** Shape-valid and of the version this build reads. */
function isModTiers(v: unknown): v is ModTiers {
  const isRecord = (x: unknown) => isObj(x) && !Array.isArray(x)
  return (
    isObj(v) &&
    v.schemaVersion === MOD_TIERS_SCHEMA &&
    [v.stats, v.ladders, v.sets].every(Array.isArray) &&
    [v.bases, v.categories].every(isRecord)
  )
}

/** The mod tier files (PoE1: 600 kB), held by the background. A dev build passes the URLs of its packaged copy. */
export function createModTiers(
  deps: RemoteDeps,
  urls = { manifest: MOD_TIERS_MANIFEST_URL, base: MOD_TIERS_BASE_URL },
): RemoteJson<ModTiers> {
  return createRemoteJson({
    name: 'mod-tiers',
    manifestUrl: urls.manifest,
    fileUrl: (game) => `${urls.base}mod-tiers-${game}.json`,
    schemaVersion: MOD_TIERS_SCHEMA,
    isValid: isModTiers,
    deps,
  })
}

// --- statTiers message ----------------------------------------------------------------

export interface StatTiersRequest {
  type: 'statTiers'
  game: Game
  statId: string
  item: ItemRef
}

const MAX_STAT_ID_LENGTH = 128

/** Structural check of an untrusted message: the page picks the stat and the item. */
export function isStatTiersRequest(m: unknown): m is StatTiersRequest {
  return (
    isObj(m) &&
    m.type === 'statTiers' &&
    (m.game === 'poe1' || m.game === 'poe2') &&
    typeof m.statId === 'string' &&
    m.statId.length <= MAX_STAT_ID_LENGTH &&
    isItemRef(m.item)
  )
}
