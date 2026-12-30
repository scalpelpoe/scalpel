import { defineContentScript } from 'wxt/utils/define-content-script'
import { PAGE_MATCHES } from '../config'
import { startSearchForm } from '../page/search-form'
import { startStatBox } from '../page/stat-box'
import { startStatField } from '../page/stat-field'
import { installTap } from '../tap/tap'

export default defineContentScript({
  matches: PAGE_MATCHES,
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installTap(window, (m) => window.postMessage(m, location.origin))
    try {
      startStatBox(window)
    } catch {
      // the stat filter must never stop the tap
    }
    try {
      startStatField(window)
    } catch {
      // nor the tier boxes
    }
    try {
      startSearchForm(window)
    } catch {
      // nor the search form
    }
  },
})
