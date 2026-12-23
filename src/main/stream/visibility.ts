import type { ProfileStatus } from '@scalpel/stream-contract'
import { StreamApiError, type StreamClient } from './client'

/** Show or hide the streamer's gear on the server. Turning sharing off is the only way to
 *  hide gear, so a failure throws instead of leaving it visible unnoticed. Returns null
 *  when the server no longer has the profile: then there is nothing for viewers to see. */
export async function patchVisibility(
  client: Pick<StreamClient, 'patchProfile'>,
  identity: { profileId: string; token: string },
  patch: { state: 'live' | 'hidden'; hideCharacterName?: boolean },
): Promise<ProfileStatus | null> {
  try {
    return await client.patchProfile(identity.profileId, identity.token, patch)
  } catch (e) {
    if (e instanceof StreamApiError && (e.status === 404 || e.status === 401)) return null
    const problem = patch.state === 'hidden' ? "Couldn't hide your gear, so sharing is still on" : "Couldn't turn on"
    throw new Error(`${problem}: ${(e as Error).message}`)
  }
}
