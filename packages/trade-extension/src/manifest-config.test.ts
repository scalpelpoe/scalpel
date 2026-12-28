import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { DEV_EXTENSION_ID } from '@shared/trade-link/origins'
import {
  MOD_POOLS_BASE_URL,
  MOD_POOLS_MANIFEST_URL,
  TIER_DATA_BASE_URL,
  TIER_DATA_MANIFEST_URL,
  TRADE_SELECTORS_MANIFEST_URL,
  TRADE_SELECTORS_URL,
} from '@shared/endpoints'
import { DEV_MANIFEST_KEY, manifestFor, originPatterns, REMOTE_DATA_PATTERN } from './manifest-config'

describe('manifest', () => {
  it.each(['chrome', 'firefox'])('%s: every web_accessible_resources match pattern has the path exactly /*', (b) => {
    const war = manifestFor(b, 'production').web_accessible_resources
    expect(war.length).toBeGreaterThan(0)
    for (const entry of war) {
      expect(entry.matches.length).toBeGreaterThan(0)
      for (const m of entry.matches) expect(/^[^:]+:\/\/[^/]+(\/.*)$/.exec(m)?.[1]).toBe('/*')
    }
  })

  it('exposes only the images of the sidebar; the sidebar bundle is injected, not web-accessible', () => {
    const war = manifestFor('chrome', 'production').web_accessible_resources
    expect(war.flatMap((e) => e.resources)).toEqual(['folder-icons/*.png', 'icon/32.png'])
    expect(manifestFor('chrome', 'production').permissions).toContain('scripting')
  })

  it('requests no permission the code does not use', () => {
    expect(manifestFor('chrome', 'production').permissions).toEqual(['storage', 'unlimitedStorage', 'scripting'])
  })

  it('firefox carries the AMO gecko id and declares the link data as optional; chrome has no gecko block', () => {
    const gecko = (
      manifestFor('firefox', 'production') as { browser_specific_settings?: { gecko: Record<string, unknown> } }
    ).browser_specific_settings?.gecko
    expect(gecko).toMatchObject({
      id: 'scalpel-trade@fourth.party',
      strict_min_version: '140.0',
      data_collection_permissions: { required: ['none'], optional: ['websiteContent'] },
    })
    expect('browser_specific_settings' in manifestFor('chrome', 'production')).toBe(false)
  })

  it('firefox may open the ws:// link to Scalpel: its policy never upgrades it to wss://', () => {
    const csp = (manifestFor('firefox', 'production') as { content_security_policy?: { extension_pages: string } })
      .content_security_policy?.extension_pages
    expect(csp).toBe("script-src 'self'; object-src 'self';")
    expect('content_security_policy' in manifestFor('chrome', 'production')).toBe(false)
  })

  it('raw.githubusercontent access is limited to the Scalpel repo, which holds every remote file we fetch', () => {
    const hosts = manifestFor('chrome', 'production').host_permissions
    expect(hosts).not.toContain('https://raw.githubusercontent.com/*')
    expect(hosts.filter((h) => h.includes('githubusercontent'))).toEqual([REMOTE_DATA_PATTERN])
    const prefix = REMOTE_DATA_PATTERN.slice(0, -1)
    for (const url of [
      TRADE_SELECTORS_URL,
      TRADE_SELECTORS_MANIFEST_URL,
      TIER_DATA_MANIFEST_URL,
      TIER_DATA_BASE_URL,
      MOD_POOLS_MANIFEST_URL,
      MOD_POOLS_BASE_URL,
    ])
      expect(url.startsWith(prefix)).toBe(true)
  })

  it('reduces page patterns to deduped origins', () => {
    expect(
      originPatterns([
        'https://www.pathofexile.com/trade*',
        'https://www.pathofexile.com/trade2/*',
        'https://pathofexile2.com/*',
      ]),
    ).toEqual(['https://www.pathofexile.com/*', 'https://pathofexile2.com/*'])
    expect(() => originPatterns(['<all_urls>'])).toThrow()
  })

  it('the unpacked Chrome build carries the key that gives DEV_EXTENSION_ID', () => {
    const key = (manifestFor('chrome', 'development') as { key?: string }).key
    expect(key).toBe(DEV_MANIFEST_KEY)
    const hex = createHash('sha256')
      .update(Buffer.from(key ?? '', 'base64'))
      .digest('hex')
      .slice(0, 32)
    const id = [...hex].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join('')
    expect(id).toBe(DEV_EXTENSION_ID)
  })

  it('store zips and Firefox carry no key', () => {
    expect('key' in manifestFor('chrome', 'store')).toBe(false)
    expect('key' in manifestFor('firefox', 'development')).toBe(false)
    expect('key' in manifestFor('firefox', 'store')).toBe(false)
  })

  it('needs Chrome 116 or newer, and Firefox has no minimum_chrome_version', () => {
    expect(manifestFor('chrome', 'store')).toMatchObject({ minimum_chrome_version: '116' })
    expect(manifestFor('chrome', 'development')).toMatchObject({ minimum_chrome_version: '116' })
    expect('minimum_chrome_version' in manifestFor('firefox', 'production')).toBe(false)
  })
})
