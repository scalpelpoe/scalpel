import { defineContentScript } from 'wxt/utils/define-content-script'
import { PAGE_MATCHES } from '../config'
import { startContentApp } from '../content/app'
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
      // Firefox has no link yet, so its build leaves the port code out.
      connectLink: import.meta.env.FIREFOX
        ? undefined
        : () => toPagePort(chrome.runtime.connect({ name: LINK_PORT_NAME })),
    })
  },
})
