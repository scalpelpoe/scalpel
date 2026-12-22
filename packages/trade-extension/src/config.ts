/**
 * Pages the content scripts run on (R31). The trade sites are SPAs: a nav link to bare `/trade`
 * (or anywhere on pathofexile2.com) is a pushState, which never injects content scripts. So the
 * scripts run on all of pathofexile2.com and on every pathofexile.com `/trade…` path (`/trade`,
 * `/trade2`), and gate everything visible on `parseTradeLocation`.
 */
export const PAGE_MATCHES: string[] = [
  'https://pathofexile2.com/*',
  'https://www.pathofexile2.com/*',
  'https://www.pathofexile.com/trade*',
  'https://pathofexile.com/trade*',
]

/** Origins of the trade sites: the only pages allowed to ask the background for page work. */
export const TRADE_ORIGINS: readonly string[] = [
  'https://www.pathofexile.com',
  'https://pathofexile.com',
  'https://pathofexile2.com',
  'https://www.pathofexile2.com',
]
