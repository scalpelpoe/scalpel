import { PAGE_MATCHES } from './config'

/** The one GitHub repo the background fetches remote data from (selector table, tier dataset, mod lists). */
export const REMOTE_DATA_PATTERN = 'https://raw.githubusercontent.com/scalpelpoe/scalpel/*'

/**
 * `web_accessible_resources.matches` takes origin-only patterns: Chrome rejects the whole
 * manifest ("Invalid match pattern") when one carries a path. Reduce page patterns to
 * `<scheme>://<host>/*`, deduped.
 */
export function originPatterns(matches: readonly string[]): string[] {
  const out = new Set<string>()
  for (const m of matches) {
    const hit = /^(\*|https?|wss?):\/\/([^/]+)\//.exec(m)
    if (!hit) throw new Error(`not a host match pattern: ${m}`)
    out.add(`${hit[1]}://${hit[2]}/*`)
  }
  return [...out]
}

/**
 * AMO requires `data_collection_permissions` on new extensions (Firefox 140+ reads it). Nothing leaves the
 * computer. `websiteContent` is for the link to the Scalpel app: Mozilla counts data passed to another program
 * too. It is optional, so the user says yes in the popup first (src/link/consent.ts).
 */
export const FIREFOX_GECKO = {
  id: 'scalpel-trade@fourth.party',
  strict_min_version: '140.0',
  data_collection_permissions: { required: ['none'], optional: ['websiteContent'] },
} as const

/**
 * Public half of a throwaway RSA key. Chrome derives the extension id from it, so unpacked builds
 * keep one id (DEV_EXTENSION_ID in src/shared/trade-link/origins.ts). Not a secret; the private
 * half was never kept. Store builds omit it: the stores assign their own id.
 */
export const DEV_MANIFEST_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxeOF65rKi2qnHwb59+HkmosuudWs5uShg6N+eGj12Ib3dq/DGh427pjhVP7EMEyep8cAgnCJ3WqbmSDCzSn9eAdTGii3+u/d7a5hd9/aOuPk52cA4IhHeX8iG2X1ZZ8d8yGXJ0rHQXM2TE3oiWCs3mtqsYioFv8G2m2QQ9Bo2Grzx0zC8MfJY7GhwzxU7UZ924uA9q5WI363k1sgch2RrbAZkOkJTVUWy/oRtN7SyvnnKeONyuQM+Rr9iDLoqAx2ISHaVYIjFkAnhikonOhOEr3FYIRjR3X8twEb8CoyCqTTb1LRKPaKWqg71vMel48K2z1b6tCttx5MODNmR5sdNQIDAQAB'

/**
 * Firefox's default policy adds `upgrade-insecure-requests`, which turns the link's ws://127.0.0.1 into wss://
 * and breaks it. This is that default without it.
 */
export const FIREFOX_CSP = "script-src 'self'; object-src 'self';"

/** The manifest fields wxt.config adds (WXT fills in name, version, entrypoints). */
export function manifestFor(browser: string, mode: string) {
  return {
    name: 'Scalpel Trade',
    description:
      'Bookmarks, search history, pins and price info for the Path of Exile trade site. Works with PoE1 and PoE2.',
    // `scripting`: the background injects the lazy sidebar bundle into the asking tab (R23).
    permissions: ['storage', 'unlimitedStorage', 'scripting'],
    // raw.githubusercontent: only the Scalpel repo (selector table, tier data, mod lists; see @shared/endpoints).
    host_permissions: [...PAGE_MATCHES, 'https://poe.ninja/*', REMOTE_DATA_PATTERN],
    // <img> sources inside the sidebar, so the trade pages must be allowed to load them.
    web_accessible_resources: [
      { resources: ['folder-icons/*.png', 'icon/32.png'], matches: originPatterns(PAGE_MATCHES) },
    ],
    ...(browser !== 'firefox' ? { minimum_chrome_version: '116' } : {}),
    ...(browser !== 'firefox' && mode !== 'store' ? { key: DEV_MANIFEST_KEY } : {}),
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: { gecko: FIREFOX_GECKO },
          content_security_policy: { extension_pages: FIREFOX_CSP },
        }
      : {}),
  }
}
