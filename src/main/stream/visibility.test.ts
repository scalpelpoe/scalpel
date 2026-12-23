import type { ProfileStatus } from '@scalpel/stream-contract'
import { describe, expect, it, vi } from 'vitest'
import { StreamApiError } from './client'
import { patchVisibility } from './visibility'

const identity = { profileId: 'p1', token: 't' }
const failing = (e: Error) => ({ patchProfile: vi.fn(async () => Promise.reject(e)) })

describe('patchVisibility', () => {
  it('hides the profile and returns its new status', async () => {
    const status = { profileId: 'p1', state: 'hidden' } as ProfileStatus
    const client = { patchProfile: vi.fn(async () => status) }
    expect(await patchVisibility(client, identity, { state: 'hidden' })).toBe(status)
    expect(client.patchProfile).toHaveBeenCalledWith('p1', 't', { state: 'hidden' })
  })

  it('throws when the gear could still be visible', async () => {
    await expect(patchVisibility(failing(new Error('unreachable')), identity, { state: 'hidden' })).rejects.toThrow(
      "Couldn't hide your gear, so sharing is still on: unreachable",
    )
    await expect(
      patchVisibility(failing(new StreamApiError('server error', 500)), identity, { state: 'hidden' }),
    ).rejects.toThrow('server error')
  })

  it.each([401, 404])('treats a profile the server no longer has (%i) as hidden', async (status) => {
    expect(await patchVisibility(failing(new StreamApiError('gone', status)), identity, { state: 'hidden' })).toBeNull()
  })
})
