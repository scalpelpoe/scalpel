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

/**
 * Page script -> content script, on `document`: a min or max box of a stat filter got a `focusin`. An event and not a
 * posted message, as the content script has to know the stat before the next key. `detail` is a `StatFieldMessage` as
 * JSON: only a string gets from one world to the other in Chrome and in Firefox.
 */
export const STAT_FIELD_EVENT = 'scalpel-trade-stat-field'

/** `at` is the box's place among all `input.minmax` of the page. */
export interface StatFieldMessage {
  at: number
  statId: string
  /** The selected item. */
  item: ItemRef
}
