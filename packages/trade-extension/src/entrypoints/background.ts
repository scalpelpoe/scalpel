import { defineBackground } from 'wxt/utils/define-background'
import { createCacheBlobStore } from '../background/blob-store'
import { acceptLinkPort, createMessageHandler } from '../background/handler'
import { createIconLoader } from '../background/search-icons'
import { LEGACY_TIER_DATA_KEYS } from '../background/tiers'
import { createClientIdReader, createLinkClient, type SocketLike } from '../link/client'
import { openInTradeTab } from '../link/open-tab'
import { toPagePort } from '../link/page'
import { createKv, type KeyValueStore } from '../storage/kv'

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
  // Firefox has no link yet: its store review questions about a local socket are open, and Scalpel refuses
  // moz-extension origins anyway. The build drops the link code entirely there.
  const checkLink = import.meta.env.FIREFOX ? async () => false : startLink(kv)
  chrome.runtime.onMessage.addListener(
    createMessageHandler({
      runtimeId: chrome.runtime.id,
      extensionUrl: chrome.runtime.getURL(''),
      scripting: chrome.scripting,
      // The tier file is the one large blob: Cache API (never storage.local, which broadcasts to every tab).
      tiers: { ...base, blobs: createCacheBlobStore('scalpel-trade-tiers') },
      prices: base,
      selectors: { ...base, cache: kv },
      icons,
      checkLink,
    }),
  )
})

/** The link to the Scalpel app, and the port pages wake it through. Returns the popup's "is Scalpel there?" check. */
function startLink(kv: KeyValueStore): () => Promise<boolean> {
  const link = createLinkClient({
    openSocket: (url) => new WebSocket(url) as SocketLike,
    clientId: createClientIdReader(kv),
    version: chrome.runtime.getManifest().version,
    openUrl: (url) =>
      openInTradeTab(url, chrome.tabs, (windowId) => chrome.windows.update(windowId, { focused: true })),
  })
  chrome.runtime.onConnect.addListener((port) => {
    acceptLinkPort(port, chrome.runtime.id, (p) => link.addPage(toPagePort(p)))
  })
  return () => link.checkConnected()
}
