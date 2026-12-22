import { describe, expect, it } from 'vitest'
import { DEV_EXTENSION_ID, isPinnedOrigin, STORE_EXTENSION_IDS } from './origins'

describe('isPinnedOrigin', () => {
  it('accepts only the pinned ids', () => {
    expect(STORE_EXTENSION_IDS).toContain('cmfpimncnhihbfadlhibckbkoalohhna')
    for (const id of [DEV_EXTENSION_ID, ...STORE_EXTENSION_IDS])
      expect(isPinnedOrigin(`chrome-extension://${id}`), id).toBe(true)
    for (const o of [
      undefined,
      '',
      'null',
      'https://pathofexile2.com',
      `chrome-extension://${'a'.repeat(32)}`,
      `chrome-extension://${DEV_EXTENSION_ID}.evil.com`,
      `https://${DEV_EXTENSION_ID}`,
      'moz-extension://x',
    ])
      expect(isPinnedOrigin(o), String(o)).toBe(false)
  })
})
