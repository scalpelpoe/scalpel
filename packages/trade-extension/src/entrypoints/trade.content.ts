import { defineContentScript } from 'wxt/utils/define-content-script'
import { PAGE_MATCHES } from '../config'
import { startContentApp } from '../content/app'
import '../content/compact-header.css'
import '../content/external-links.css'
import '../content/item-mods.css'
import '../content/number-fields.css'
import '../content/one-line.css'
import { LINK_PORT_NAME, toPagePort } from '../link/page'
import { requestSidebar } from '../sidebar/loader'
import { requestRebuild } from '../site/rebuild-client'
import { requestSelectors } from '../site/selectors-client'
import { createChromeHub, createKv } from '../storage/kv'

export default defineContentScript({
  matches: PAGE_MATCHES,
  runAt: 'document_idle',
  main() {
    const send = (m: unknown): Promise<unknown> => chrome.runtime.sendMessage(m)
    startContentApp({
      win: window,
      kv: createKv(chrome.storage.local),
      hub: createChromeHub('local'),
      // The background injects the sidebar bundle (React and pages) into this frame on demand (R23).
      loadSidebar: () => requestSidebar(send),
      requestSelectors: () => requestSelectors(send),
      rebuildQuery: (game, title) => requestRebuild(send, game, title),
      requestItemMods: send,
      learnItemMods: send,
      connectLink: () => toPagePort(chrome.runtime.connect({ name: LINK_PORT_NAME })),
    })
  },
})
