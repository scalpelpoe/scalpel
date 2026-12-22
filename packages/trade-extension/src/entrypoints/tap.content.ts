import { defineContentScript } from 'wxt/utils/define-content-script'
import { PAGE_MATCHES } from '../config'
import { installTap } from '../tap/tap'

export default defineContentScript({
  matches: PAGE_MATCHES,
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installTap(window, (m) => window.postMessage(m, location.origin))
  },
})
