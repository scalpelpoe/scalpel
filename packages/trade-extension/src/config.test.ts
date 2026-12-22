import { describe, expect, it } from 'vitest'
import { PAGE_MATCHES, TRADE_ORIGINS } from './config'
import tap from './entrypoints/tap.content'
import trade from './entrypoints/trade.content'

/** Chrome match-pattern semantics for `https://host/path` patterns: `*` in the path matches anything. */
function matches(pattern: string, url: string): boolean {
  const m = /^(https?):\/\/([^/]+)(\/.*)$/.exec(pattern)
  if (!m) throw new Error(`unsupported pattern ${pattern}`)
  const u = new URL(url)
  if (u.protocol !== `${m[1]}:` || u.host !== m[2]) return false
  const path = new RegExp(
    `^${m[3]
      .split('*')
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  )
  return path.test(u.pathname + u.search)
}

const injected = (url: string) => PAGE_MATCHES.some((p) => matches(p, url))

describe('PAGE_MATCHES (R31)', () => {
  it('both content scripts run on the shared page patterns', () => {
    expect(trade.matches).toEqual(PAGE_MATCHES)
    expect(tap.matches).toEqual(PAGE_MATCHES)
  })

  it.each([
    'https://pathofexile2.com/home',
    'https://pathofexile2.com/trade',
    'https://www.pathofexile2.com/trade/search/poe2/Standard',
    'https://www.pathofexile.com/trade',
    'https://pathofexile.com/trade/search/Standard/abc',
    'https://www.pathofexile.com/trade2/search/poe2/Standard',
  ])('injects on %s, so an SPA arrival at the trade site finds the scripts', (url) => {
    expect(injected(url)).toBe(true)
  })

  it.each([
    'https://www.pathofexile.com/forum',
    'https://www.pathofexile.com/',
    'https://example.com/trade',
  ])('does not inject on %s', (url) => expect(injected(url)).toBe(false))

  it('trade origins are the page origins', () => {
    const origins = new Set(PAGE_MATCHES.map((p) => new URL(p.replace('*', 'x')).origin))
    expect([...TRADE_ORIGINS].sort()).toEqual([...origins].sort())
  })
})
