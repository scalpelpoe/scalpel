import { defineBackground } from 'wxt/utils/define-background'
import { createCacheBlobStore } from '../background/blob-store'
import { createCorrections } from '../background/corrections'
import { acceptLinkPort, createMessageHandler } from '../background/handler'
import { createHistoryLog } from '../background/history-log'
import { createLiveFinds } from '../background/live-finds'
import { createModPools } from '../background/mod-pools'
import { createModTiers } from '../background/mod-tiers'
import { createIconLoader } from '../background/search-icons'
import { LEGACY_TIER_DATA_KEYS } from '../background/tiers'
import { createUniqueRolls } from '../background/unique-rolls'
import { hasLinkConsent } from '../link/consent'
import { createClientIdReader, createLinkClient, type SocketLike, type TradeLinkClient } from '../link/client'
import { openInTradeTab } from '../link/open-tab'
import { toPagePort } from '../link/page'
import { createKv, type KeyValueStore } from '../storage/kv'
import { createMemoryStorage } from '../storage/memory-kv'

export default defineBackground(() => {
  const kv = createKv(chrome.storage.local)
  const fetchJson = async (url: string): Promise<unknown> => {
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
  const fetchText = async (url: string): Promise<string> => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  }
  const base = { fetchJson, fetchText, kv, now: () => Date.now() }
  // Builds before I4 kept the multi-MB tier file in storage.local; it now lives in the Cache API.
  void chrome.storage.local.remove([...LEGACY_TIER_DATA_KEYS]).catch(() => {})
  // Packaged with the extension (wxt.config), and read only when something needs search icons.
  const icons = { loadIcons: createIconLoader((game) => fetchJson(chrome.runtime.getURL(`item-icons/${game}.json`))) }
  const link = startLink(kv)
  const focusWindow = (windowId: number) => chrome.windows.update(windowId, { focused: true })
  const liveFinds = createLiveFinds({ kv, tabs: chrome.tabs, focusWindow, now: base.now })
  // The tabs have other ids now, and most of the listings are gone.
  chrome.runtime.onStartup.addListener(() => void liveFinds.drop(null))
  // Dev builds read the packaged copy (wxt.config), to try a change of the build script. No blob cache there, so a
  // rebuilt file shows after a reload. Nothing in the storage either: a release build has the same extension id, and its
  // failed download would block the packaged copy for 30 minutes.
  const modPools = import.meta.env.DEV
    ? createModPools(
        { ...base, kv: createMemoryStorage().kv, blobs: null },
        {
          manifest: chrome.runtime.getURL('mod-pools/mod-pools-manifest.json'),
          base: chrome.runtime.getURL('mod-pools/'),
        },
      )
    : createModPools({ ...base, blobs: createCacheBlobStore('scalpel-trade-mod-pools') })
  // The same for the tier and roll files, which wxt.config packages in the same folder.
  const modTiers = import.meta.env.DEV
    ? createModTiers(
        { ...base, kv: createMemoryStorage().kv, blobs: null },
        {
          manifest: chrome.runtime.getURL('mod-pools/mod-tiers-manifest.json'),
          base: chrome.runtime.getURL('mod-pools/'),
        },
      )
    : createModTiers({ ...base, blobs: createCacheBlobStore('scalpel-trade-mod-tiers') })
  const uniqueRolls = import.meta.env.DEV
    ? createUniqueRolls(
        { ...base, kv: createMemoryStorage().kv, blobs: null },
        {
          manifest: chrome.runtime.getURL('mod-pools/unique-rolls-manifest.json'),
          base: chrome.runtime.getURL('mod-pools/'),
        },
      )
    : createUniqueRolls({ ...base, blobs: createCacheBlobStore('scalpel-trade-unique-rolls') })
  chrome.runtime.onMessage.addListener(
    createMessageHandler({
      runtimeId: chrome.runtime.id,
      extensionUrl: chrome.runtime.getURL(''),
      scripting: chrome.scripting,
      // The tier file is the one large blob: Cache API (never storage.local, which broadcasts to every tab).
      tiers: { ...base, blobs: createCacheBlobStore('scalpel-trade-tiers') },
      modPools,
      modTiers,
      uniqueRolls,
      corrections: createCorrections({ kv, pools: modPools, now: base.now }),
      prices: base,
      selectors: { ...base, cache: kv },
      icons,
      history: createHistoryLog(kv),
      liveFinds,
      checkLink: () => link.checkConnected(),
      isLinked: () => link.isConnected(),
    }),
  )
})

/** The link to the Scalpel app, and the port pages wake it through. */
function startLink(kv: KeyValueStore): TradeLinkClient {
  const link = createLinkClient({
    openSocket: (url) => new WebSocket(url) as SocketLike,
    clientId: createClientIdReader(kv),
    version: chrome.runtime.getManifest().version,
    openUrl: (url) =>
      openInTradeTab(url, chrome.tabs, (windowId) => chrome.windows.update(windowId, { focused: true })),
    ...(import.meta.env.FIREFOX
      ? {
          allowed: hasLinkConsent,
          // Firefox stops the background after 30 s without an extension API call, socket or not.
          keepAlive: () => void chrome.runtime.getPlatformInfo(),
          // Scalpel holds the connection while it asks the user about a new Firefox. Shorter than those 30 s.
          welcomeMs: 25_000,
        }
      : {}),
  })
  if (import.meta.env.FIREFOX) {
    chrome.permissions.onAdded.addListener(() => void link.checkConnected())
    chrome.permissions.onRemoved.addListener(() => {
      void hasLinkConsent().then((ok) => ok || link.close())
    })
  }
  chrome.runtime.onConnect.addListener((port) => {
    acceptLinkPort(port, chrome.runtime.id, (p) => link.addPage(toPagePort(p)))
  })
  return link
}
