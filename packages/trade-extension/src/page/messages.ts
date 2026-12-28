import type { ItemRef } from '../mod-pools/resolve'
import type { TAP_SOURCE } from '../tap/messages'

/** Page script -> content script. */
export type PageItemMessage =
  /** The item selected in the search: on every change, and as the answer to `item?`. */
  | { source: typeof TAP_SOURCE; kind: 'item'; item: ItemRef }
  /**
   * Whether the open box has the narrower list now, and whether it kept the full one because the data is
   * behind. Posted when that changes.
   */
  | { source: typeof TAP_SOURCE; kind: 'stat-list'; filtered: boolean; behind: boolean }
  /** The stat box is not as expected, so it is left alone. Posted once per page load. */
  | { source: typeof TAP_SOURCE; kind: 'stat-box-error'; reason: string }

/** Content script -> page script. */
export type StatBoxMessage =
  | { source: typeof TAP_SOURCE; kind: 'item?' }
  /**
   * The stat ids to take off the list for `item`; null shows everything. `keep` has the other ids the
   * data knows. With more than `spare` stats in neither, the list is left alone.
   */
  | ({ source: typeof TAP_SOURCE; kind: 'stat-hide'; item: ItemRef } & (
      | { hide: string[]; keep: string[]; spare: number }
      | { hide: null }
    ))
