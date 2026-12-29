import { beforeEach, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => ({ headers: {} as Record<string, string> }))
const emitAppEvent = vi.hoisted(() => vi.fn())
vi.mock('../plugins/app-events', () => ({ emitAppEvent }))
vi.mock('../overlay', () => ({ getOverlayWindow: () => null }))
vi.mock('electron', () => ({
  app: { userAgentFallback: 'Scalpel-Test/1.0', on: vi.fn(), isReady: () => false },
  net: {
    request: () => {
      let respond: ((response: unknown) => void) | undefined
      return {
        on: (event: string, cb: (response: unknown) => void) => {
          if (event === 'response') respond = cb
        },
        setHeader: vi.fn(),
        write: vi.fn(),
        end: () => queueMicrotask(() => respond?.({ statusCode: 429, headers: answer.headers, on: vi.fn() })),
      }
    },
  },
}))

import { _resetRateLimitsForTests, fetchMoreListings } from './trade'

beforeEach(() => {
  emitAppEvent.mockClear()
  _resetRateLimitsForTests()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

it('tells plugins when the trade site makes Scalpel wait', async () => {
  answer.headers = { 'retry-after': '60' }
  const before = Date.now()
  await expect(fetchMoreListings('slug', ['id'])).rejects.toThrow()
  expect(emitAppEvent).toHaveBeenCalledTimes(1)
  const [event] = emitAppEvent.mock.calls[0]
  expect(event.type).toBe('trade-rate-limited')
  expect(event.until - before).toBeGreaterThanOrEqual(60_000)
  expect(event.until - before).toBeLessThan(65_000)
})

it('does not call a bot check a wait', async () => {
  answer.headers = { 'cf-mitigated': 'challenge' }
  await expect(fetchMoreListings('slug', ['id'])).rejects.toThrow('bot check')
  expect(emitAppEvent).not.toHaveBeenCalled()
})
