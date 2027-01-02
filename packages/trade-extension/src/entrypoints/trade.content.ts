import { defineContentScript } from 'wxt/utils/define-content-script'
import { PAGE_MATCHES } from '../config'
import { startContentApp } from '../content/app'
import '../content/add-mods-line.css'
import '../content/affix-chips.css'
import '../content/compact-header.css'
import '../content/highlight.css'
import '../content/item-mods.css'
import '../content/number-fields.css'
import '../content/roll-slider-row.css'
import '../content/tier-chevron.css'
import '../content/one-line.css'
import { LINK_PORT_NAME, toPagePort } from '../link/page'
import { isShowListing } from '../live-finds/types'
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
      requestStatTiers: send,
      requestAffixes: send,
      requestUniqueRolls: send,
      learnItemMods: send,
      requestCopyText: send,
      changeHistory: send,
      // Rejects when the extension was updated under this page. Then the list is out of its reach.
      shareFinds: (m) =>
        void Promise.resolve()
          .then(() => send(m))
          .catch(() => {}),
      onShowListing(cb) {
        const listener = (m: unknown, sender: chrome.runtime.MessageSender) => {
          if (sender.id === chrome.runtime.id && isShowListing(m)) cb(m.id)
        }
        chrome.runtime.onMessage.addListener(listener)
        return () => chrome.runtime.onMessage.removeListener(listener)
      },
      connectLink: () => toPagePort(chrome.runtime.connect({ name: LINK_PORT_NAME })),
    })
  },
})
