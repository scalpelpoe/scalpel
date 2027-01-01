import { UNIQUE_ROLLS_BASE_URL, UNIQUE_ROLLS_MANIFEST_URL } from '@shared/endpoints'
import type { Game } from '../site/location'
import { UNIQUE_ROLLS_SCHEMA, type UniqueRolls } from '../unique-rolls/types'
import { createRemoteJson, isObj, type RemoteDeps, type RemoteJson } from './remote-json'

/** Shape-valid and of the version this build reads. */
const isUniqueRolls = (v: unknown): v is UniqueRolls =>
  isObj(v) &&
  v.schemaVersion === UNIQUE_ROLLS_SCHEMA &&
  Array.isArray(v.stats) &&
  isObj(v.uniques) &&
  !Array.isArray(v.uniques)

/** The rolls of uniques (PoE1: 110 kB), held by the background. A dev build passes the URLs of its packaged copy. */
export function createUniqueRolls(
  deps: RemoteDeps,
  urls = { manifest: UNIQUE_ROLLS_MANIFEST_URL, base: UNIQUE_ROLLS_BASE_URL },
): RemoteJson<UniqueRolls> {
  return createRemoteJson({
    name: 'unique-rolls',
    manifestUrl: urls.manifest,
    fileUrl: (game) => `${urls.base}unique-rolls-${game}.json`,
    schemaVersion: UNIQUE_ROLLS_SCHEMA,
    isValid: isUniqueRolls,
    deps,
  })
}

/** Trade page -> background: "how far does each mod of this unique roll?" */
export interface UniqueRollsRequest {
  type: 'uniqueRolls'
  game: Game
  name: string
}

const MAX_NAME_LENGTH = 128

/** Structural check of an untrusted message: the page picks the name. */
export const isUniqueRollsRequest = (m: unknown): m is UniqueRollsRequest =>
  isObj(m) &&
  m.type === 'uniqueRolls' &&
  (m.game === 'poe1' || m.game === 'poe2') &&
  typeof m.name === 'string' &&
  m.name.length <= MAX_NAME_LENGTH
