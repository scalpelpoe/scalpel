import { beforeEach, describe, expect, it, vi } from 'vitest'

// Registered IPC handlers, by channel.
const handlers = new Map<string, (...args: unknown[]) => unknown>()

// What the mocked /api/profile request answers, one entry per request.
type ProfileAnswer = { status: number; body?: string } | 'network-error'
let profileAnswers: ProfileAnswer[] = []
let profileRequests = 0
let sessionCookie: string | null = 'session-1'
// What the hidden trade page's row lookup returns on the fallback route.
let pageResult = 'listing-not-found'

vi.mock('electron', () => {
  class FakeWindow {
    webContents = { executeJavaScript: vi.fn(async () => pageResult), on: vi.fn() }
    loadURL = vi.fn(async () => {})
    close = vi.fn()
    on = vi.fn()
  }
  return {
    app: { userAgentFallback: 'Scalpel-Test/1.0' },
    ipcMain: {
      handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
      on: vi.fn(),
    },
    shell: { openExternal: vi.fn() },
    BrowserWindow: FakeWindow,
    session: {
      defaultSession: {
        cookies: {
          get: vi.fn(async () => (sessionCookie ? [{ name: 'POESESSID', value: sessionCookie }] : [])),
          remove: vi.fn(async () => {}),
        },
      },
      fromPartition: () => ({ cookies: { set: vi.fn(async () => {}) }, webRequest: { onBeforeRequest: vi.fn() } }),
    },
    net: {
      request: vi.fn(() => {
        profileRequests++
        const answer = profileAnswers.shift() ?? 'network-error'
        const listeners: Record<string, (arg?: unknown) => void> = {}
        return {
          setHeader: vi.fn(),
          abort: vi.fn(),
          on: (event: string, cb: (arg?: unknown) => void) => {
            listeners[event] = cb
          },
          end: () =>
            queueMicrotask(() => {
              if (answer === 'network-error') return listeners.error?.(new Error('net::ERR_CONNECTION_RESET'))
              const body: Record<string, (arg?: unknown) => void> = {}
              listeners.response?.({
                statusCode: answer.status,
                on: (event: string, cb: (arg?: unknown) => void) => {
                  body[event] = cb
                },
              })
              body.data?.(Buffer.from(answer.body ?? ''))
              body.end?.()
            }),
        }
      }),
    },
  }
})

const trade = vi.hoisted(() => ({
  setTradeAuthCookie: vi.fn(),
  sendListingAction: vi.fn(),
}))
vi.mock('../trade/trade', () => ({
  ...trade,
  searchNeedsLogin: vi.fn(),
  fetchMoreListings: vi.fn(),
  getBulkExchangeId: vi.fn(),
  isBulkExchangeItem: vi.fn(),
  searchBulkExchange: vi.fn(),
  searchMapsByRegex: vi.fn(),
  searchTabletsByRegex: vi.fn(),
  searchTrade: vi.fn(),
  searchWaystonesByRegex: vi.fn(),
}))
const diagnostics = vi.hoisted(() => ({ recordMainBreadcrumb: vi.fn() }))
vi.mock('../diagnostics', () => diagnostics)
vi.mock('../profiles/profile-settings', () => ({ getProfileBackedSetting: vi.fn() }))

import type Store from 'electron-store'
import type { AppSettings } from '@shared/types'
import { register } from './trade'

register({ get: vi.fn() } as unknown as Store<AppSettings>)

const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(undefined, ...args)
const LOGGED_IN = { status: 200, body: '{"uuid":"u","name":"Account#1234"}' }

describe('poe-check-auth', () => {
  beforeEach(async () => {
    sessionCookie = 'session-1'
    await call('poe-logout') // forgets the last confirmed login
    profileAnswers = []
    profileRequests = 0
    trade.setTradeAuthCookie.mockClear()
  })

  it('confirms a login from the profile endpoint', async () => {
    profileAnswers = [LOGGED_IN]
    expect(await call('poe-check-auth')).toEqual({ loggedIn: true, accountName: 'Account#1234' })
    expect(trade.setTradeAuthCookie).toHaveBeenLastCalledWith('session-1')
  })

  it('keeps a confirmed login when the profile endpoint gives no answer', async () => {
    profileAnswers = [LOGGED_IN]
    await call('poe-check-auth')
    profileAnswers = [{ status: 403, body: '<html>Just a moment...</html>' }]
    expect(await call('poe-check-auth')).toEqual({ loggedIn: true, accountName: 'Account#1234' })
    expect(trade.setTradeAuthCookie).toHaveBeenLastCalledWith('session-1')
  })

  it('retries once when the request got no answer', async () => {
    profileAnswers = ['network-error', LOGGED_IN]
    expect(await call('poe-check-auth')).toEqual({ loggedIn: true, accountName: 'Account#1234' })
    expect(profileRequests).toBe(2)
  })

  it('does not retry straight into a rate limit or a Cloudflare page', async () => {
    profileAnswers = [{ status: 429 }, LOGGED_IN]
    expect(await call('poe-check-auth')).toEqual({ loggedIn: false })
    expect(profileRequests).toBe(1)
  })

  it('stops keeping a login that has gone unconfirmed for 30 minutes', async () => {
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      profileAnswers = [LOGGED_IN]
      await call('poe-check-auth')
      clock.mockReturnValue(now + 29 * 60 * 1000)
      profileAnswers = [{ status: 503 }]
      expect(await call('poe-check-auth')).toEqual({ loggedIn: true, accountName: 'Account#1234' })
      clock.mockReturnValue(now + 31 * 60 * 1000)
      profileAnswers = [{ status: 503 }]
      expect(await call('poe-check-auth')).toEqual({ loggedIn: false })
      expect(trade.setTradeAuthCookie).toHaveBeenLastCalledWith(null)
    } finally {
      clock.mockRestore()
    }
  })

  it('logs out on the 401 GGG sends a logged-out session', async () => {
    profileAnswers = [LOGGED_IN]
    await call('poe-check-auth')
    profileAnswers = [{ status: 401, body: '{"error":{"code":8,"message":"Unauthorized"}}' }]
    expect(await call('poe-check-auth')).toEqual({ loggedIn: false })
    expect(trade.setTradeAuthCookie).toHaveBeenLastCalledWith(null)
  })

  it('does not carry a login over to a different session cookie', async () => {
    profileAnswers = [LOGGED_IN]
    await call('poe-check-auth')
    sessionCookie = 'session-2'
    profileAnswers = [{ status: 503 }, { status: 503 }]
    expect(await call('poe-check-auth')).toEqual({ loggedIn: false })
  })

  it('stays logged out when there was never a confirmed login', async () => {
    profileAnswers = ['network-error', 'network-error']
    expect(await call('poe-check-auth')).toEqual({ loggedIn: false })
  })
})

describe('visit-hideout / whisper-seller', () => {
  beforeEach(() => {
    trade.sendListingAction.mockReset()
    diagnostics.recordMainBreadcrumb.mockClear()
  })

  it("returns the trade site's answer, including in demand", async () => {
    trade.sendListingAction.mockResolvedValueOnce({ status: 'in-demand' })
    expect(await call('visit-hideout', 'query', 'listing-1', 'Standard')).toEqual({ status: 'in-demand' })
    expect(trade.sendListingAction).toHaveBeenCalledWith('listing-1')
    expect(diagnostics.recordMainBreadcrumb).toHaveBeenCalledWith('trade action direct: in-demand')
  })

  it('reports a fallback click that found nothing as a failure, not a success', async () => {
    trade.sendListingAction.mockResolvedValueOnce(null)
    pageResult = 'listing-not-found'
    const result = (await call('whisper-seller', 'query', 'listing-2', 'Standard')) as {
      status: string
      message?: string
    }
    expect(result.status).toBe('failed')
    expect(result.message).toMatch(/isn't on the trade page/)
  })

  it('reports a fallback click as a success', async () => {
    trade.sendListingAction.mockResolvedValueOnce(null)
    pageResult = 'clicked-direct'
    expect(await call('visit-hideout', 'query', 'listing-3', 'Standard')).toEqual({ status: 'success' })
  })
})

describe('checkLoginOnce', () => {
  /** A fresh run: no login check has happened yet. */
  async function freshRun() {
    vi.resetModules()
    const mod = await import('./trade')
    mod.register({ get: vi.fn() } as unknown as Store<AppSettings>)
    profileRequests = 0
    sessionCookie = 'session-1'
    return mod
  }

  it('checks the login once per run, whatever the answer', async () => {
    const { checkLoginOnce } = await freshRun()
    profileAnswers = [{ status: 503 }]
    checkLoginOnce()
    checkLoginOnce()
    await vi.waitFor(() => expect(trade.setTradeAuthCookie).toHaveBeenLastCalledWith(null))
    checkLoginOnce()
    await new Promise((r) => setTimeout(r, 0))
    expect(profileRequests).toBe(1)
  })

  it('does nothing when a check already ran', async () => {
    const { checkLoginOnce } = await freshRun()
    profileAnswers = [LOGGED_IN]
    await call('poe-check-auth')
    checkLoginOnce()
    await new Promise((r) => setTimeout(r, 0))
    expect(profileRequests).toBe(1)
  })
})
