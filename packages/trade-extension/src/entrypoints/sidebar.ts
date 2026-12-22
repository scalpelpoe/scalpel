import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script'
import { SIDEBAR_GLOBAL } from '../sidebar/contract'
import { mountSidebar } from '../sidebar/mount'

/**
 * The sidebar bundle (React and the pages), kept out of the content script so rows stay
 * React-free. The background injects it on demand (`scripting.executeScript`, see
 * sidebar/loader.ts); it publishes its mount function in the content script's isolated world.
 */
export default defineUnlistedScript(() => {
  ;(globalThis as Record<string, unknown>)[SIDEBAR_GLOBAL] = mountSidebar
})
