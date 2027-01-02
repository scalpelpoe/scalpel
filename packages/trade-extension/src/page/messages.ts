import type { Roll } from '../listings/search-value'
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

/**
 * Content script -> page script, on `document`: which stat is every min and max box for? The page script answers before
 * the dispatch returns, with a `StatFieldsMessage` as JSON. No answer means that the form can't be read. After it was
 * asked once, it also says when the answer may be another one.
 */
export const STAT_FIELDS_ASK_EVENT = 'scalpel-trade-stat-fields-ask'
export const STAT_FIELDS_EVENT = 'scalpel-trade-stat-fields'
export const STAT_FIELDS_CHANGED_EVENT = 'scalpel-trade-stat-fields-changed'

export interface StatFieldsMessage {
  /** For each `input.minmax` of the page; null where it is not a stat's. */
  stats: Array<string | null>
  /** The selected item. */
  item: ItemRef
}

/** The same for the rows of the open "+ Add Stat Filter" list. The answer is a `StatOptionsMessage` as JSON. */
export const STAT_OPTIONS_ASK_EVENT = 'scalpel-trade-stat-options-ask'
export const STAT_OPTIONS_EVENT = 'scalpel-trade-stat-options'

/** The rows of that list. */
export const STAT_OPTION = 'li.multiselect__element'

export interface StatOptionsMessage {
  /** For each row, the id of its stat; null for the title of a group. */
  stats: Array<string | null>
  /** The selected item. */
  item: ItemRef
}

/**
 * Content script -> page script, on `document`: look at the site's search form, or change it. `detail` is a `FormAsk`
 * as JSON. The page script answers before the dispatch returns, with a `FormAnswer` as JSON. No answer means that the
 * form can't be used.
 */
export const FORM_ASK_EVENT = 'scalpel-trade-form-ask'
export const FORM_ANSWER_EVENT = 'scalpel-trade-form-answer'

export type FormAsk =
  | { kind: 'state'; statId?: string }
  /** `text` and `rolls` are of the mod on the item, for the min. */
  | { kind: 'add'; statId: string; text: string; rolls: Roll[][] }
  /** Search for items without it. */
  | { kind: 'not'; statId: string }
  | { kind: 'remove'; statId: string }
  /** A search was sent, for these stats. Clicks before it can't be undone as such. */
  | ({ kind: 'searched' } & Partial<StatIds>)

export interface StatIds {
  /** The stats that are searched for. */
  on: string[]
  /** Those of the Not groups. */
  not: string[]
}

/** What a search does with a stat: it wants it, leaves out the items that have it, or neither. */
export type StatUse = 'in' | 'not' | 'out'

export const statUse = ({ on, not }: StatIds, statId: string): StatUse =>
  on.includes(statId) ? 'in' : not.includes(statId) ? 'not' : 'out'

/** The form after what was asked. */
export interface FormAnswer extends StatIds {
  /** Whether the site can search for `statId`. */
  known: boolean
}
