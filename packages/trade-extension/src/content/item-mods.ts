import type { ItemModsRequest } from '../background/mod-pools'
import { isItemRef, type ItemModsReply, type ItemRef } from '../mod-pools/resolve'
import type { StatBoxMessage } from '../page/messages'
import type { Game } from '../site/location'
import { TAP_SOURCE } from '../tap/messages'
import { featureHealth } from './health'
import { STAT_INPUT } from './stat-prefix'

/** A reply names up to 19,000 ids, so only the newest are kept. */
const MAX_REPLIES = 10
const MAX_REASON_LENGTH = 200

export interface ItemModsView {
  /** The open box. */
  open: HTMLElement | null
  /**
   * `filtered` only while the page script says the list is; `off` until then. `behind` when the background
   * or the page script finds the data older than the site's list. `unavailable` when the request gave no
   * answer or the page script gave up on the box.
   */
  state: ItemModsReply['status'] | 'off'
  label: string
  /** The rarity that narrowed a `filtered` list, as the page names it. Null when none did. */
  rarity: string | null
  /** The user typed a backtick or turned the filter off by hand for this search. */
  asked: boolean
}

export interface ItemModsDeps {
  /** The setting. */
  on(): boolean
  /** Null off trade pages. */
  game(): Game | null
  /** Asks the background which stats the item can't have. */
  request(m: ItemModsRequest): Promise<unknown>
  render(view: ItemModsView): void
}

export interface ItemMods {
  /** Switches the filter for the open box, until it closes. */
  flip(): void
  /** Turns the filter off for the open box, until it closes. */
  showAll(): void
  /** True once the user has typed a backtick on this page. */
  used(): boolean
  /** The background has new corrections: its replies are asked for again. */
  refresh(): void
  routeChanged(): void
  settingsChanged(): void
  stop(): void
}

type Filtered = Extract<ItemModsReply, { status: 'filtered' }>

const isIds = (v: unknown): boolean => Array.isArray(v) && v.every((id) => typeof id === 'string')

function isReply(v: unknown): v is ItemModsReply {
  if (typeof v !== 'object' || v === null) return false
  const { status, label, hide, keep, spare } = v as Partial<
    Record<'status' | 'label' | 'hide' | 'keep' | 'spare', unknown>
  >
  switch (status) {
    case 'behind':
    case 'no-item':
    case 'unavailable':
      return true
    case 'no-data':
      return typeof label === 'string'
    case 'filtered':
      return typeof label === 'string' && isIds(hide) && isIds(keep) && typeof spare === 'number'
    default:
      return false
  }
}

/** The page can add others. */
export const knownFields = ({ name, type, category, rarity }: ItemRef): ItemRef => ({ name, type, category, rarity })

const keyOf = (game: Game | null, item: ItemRef | null) => JSON.stringify([game, item])

/**
 * The item mod filter: takes the selected item from the page script (src/page/stat-box.ts), asks the
 * background which stats it can't have, and sends those back for the page script to hide. The page can
 * forge its messages, and without a good answer the site's full list stays.
 */
export function startItemMods(win: Window, deps: ItemModsDeps): ItemMods {
  const doc = win.document
  let game: Game | null = null
  let item: ItemRef | null = null
  /** The background's reply for `item`. */
  let reply: ItemModsReply | null = null
  /** `reply` is from before the last corrections, as the request for the new one failed. */
  let stale = false
  /** The hide list the page script has for `item`. */
  let sent: string[] | null = null
  let box: HTMLElement | null = null
  /** The user's choice for the open box; it wins over the setting. */
  let override: boolean | null = null
  /** The page script says that the open box has the narrower list. */
  let listed = false
  /** The page script says that the data is behind the open box's list. */
  let behind = false
  /** Why the page script left the stat box alone. */
  let problem: string | null = null
  let reported = false
  let view: ItemModsView = { open: null, state: 'off', label: '', rarity: null, asked: false }
  let stopped = false
  let flipped = false
  const replies = new Map<string, ItemModsReply>()
  /** Which `generation` each running request is from. */
  const running = new Map<string, number>()
  /** Grows with new corrections, which make the replies before them out of date. */
  let generation = 0

  const isOn = () => game !== null && (override ?? deps.on())

  const post = (message: StatBoxMessage) => {
    try {
      win.postMessage(message, win.location.origin)
    } catch {
      // the site's own list stays
    }
  }

  const postHide = (filtered: Filtered | null) => {
    if (!item) return
    sent = filtered?.hide ?? null
    const list = filtered ? { hide: filtered.hide, keep: filtered.keep, spare: filtered.spare } : { hide: null }
    post({ source: TAP_SOURCE, kind: 'stat-hide', item, ...list })
  }

  /** What is known belongs to one game. The page is asked for its item, as it may have posted it before we listened. */
  const syncGame = () => {
    const next = deps.game()
    if (next === game) return
    postHide(null)
    game = next
    item = null
    reply = null
    stale = false
    override = null
    if (game) post({ source: TAP_SOURCE, kind: 'item?' })
  }

  const ask = async (question: ItemModsRequest) => {
    const key = keyOf(question.game, question.item)
    const asked = generation
    if (running.get(key) === asked) return
    running.set(key, asked)
    let answer: ItemModsReply = { status: 'unavailable' }
    try {
      const raw = await deps.request(question)
      if (isReply(raw)) answer = raw
    } catch {
      // no background, or the extension was updated under the page
    }
    // A newer request has taken its place, or will when the filter is on again.
    if (asked !== generation) return
    running.delete(key)
    if (answer.status !== 'unavailable') {
      replies.set(key, answer)
      if (replies.size > MAX_REPLIES) replies.delete(replies.keys().next().value!)
    }
    // A late one is only kept: by now another item can be selected. No answer is no reason to drop a list.
    if (key === keyOf(game, item)) {
      stale = answer.status === 'unavailable' && reply !== null
      if (!stale) reply = answer
    }
    update()
  }

  const setBox = (next: HTMLElement | null) => {
    box = next
    override = null
    listed = false
    behind = false
    // Worth another try, once per opening.
    if (next && reply?.status === 'unavailable') reply = null
  }

  const stateNow = (): ItemModsView['state'] => {
    if (!isOn()) return 'off'
    if (reply && (listed || reply.status !== 'filtered')) return reply.status
    if (reply && behind) return 'behind'
    return problem === null ? 'off' : 'unavailable'
  }

  const render = () => {
    const state = stateNow()
    const next: ItemModsView = {
      open: box,
      state,
      label: reply?.status === state && 'label' in reply ? reply.label : '',
      // A unique searched by name has its own mods, whatever the rarity says.
      rarity: state === 'filtered' && item && !item.name ? item.rarity : null,
      asked: override !== null,
    }
    if ((Object.keys(next) as (keyof ItemModsView)[]).every((key) => next[key] === view[key])) return
    view = next
    try {
      deps.render(next)
    } catch {
      // the filter works without its view
    }
  }

  /** Brings the page and the view in line with the state. `answer`: the page waits for a message, changed or not. */
  const update = (answer = false) => {
    if (stopped) return
    // The route can be ahead of `routeChanged`.
    syncGame()
    // The site can take a focused box away without a `blur`.
    if (box && !box.isConnected) setBox(null)
    const on = isOn()
    // With the filter off no list is up, so there is nothing to keep: turning it on asks again.
    if (!on && stale) {
      reply = null
      stale = false
    }
    if (on && game && item && !reply) void ask({ type: 'itemMods', game, item })
    const filtered = on && reply?.status === 'filtered' ? reply : null
    if (answer || (filtered?.hide ?? null) !== sent) postHide(filtered)
    if (on && problem !== null && !reported) {
      featureHealth.getState().report('itemMods', problem)
      reported = true
    }
    render()
  }

  const onMessage = (event: MessageEvent) => {
    if (event.source !== win) return
    const data = event.data as Partial<
      Record<'source' | 'kind' | 'item' | 'filtered' | 'behind' | 'reason', unknown>
    > | null
    if (typeof data !== 'object' || data === null || data.source !== TAP_SOURCE) return
    if (data.kind === 'item') {
      // The page script has dropped its list for the old item, also when the new one is of no use here.
      const next = isItemRef(data.item) ? knownFields(data.item) : null
      if (keyOf(game, next) !== keyOf(game, item)) {
        item = next
        reply = replies.get(keyOf(game, next)) ?? null
        stale = false
        listed = false
        behind = false
      }
      // Also for the same item: the page script forgets the list when the site replaces its store.
      update(true)
    } else if (data.kind === 'stat-list' && typeof data.filtered === 'boolean') {
      listed = data.filtered
      behind = data.behind === true
      update()
    } else if (data.kind === 'stat-box-error' && typeof data.reason === 'string') {
      problem = data.reason.slice(0, MAX_REASON_LENGTH)
      update()
    }
  }

  const openAt = (target: EventTarget | null) => {
    const el = target as Element | null
    if (!el?.matches?.(STAT_INPUT)) return
    const next = el.closest<HTMLElement>('.multiselect')
    if (next === box) return
    setBox(next)
    update()
    // The old list stays up while this asks.
    if (next && stale && isOn() && game && item) void ask({ type: 'itemMods', game, item })
  }
  const onFocusIn = (event: FocusEvent) => openAt(event.target)
  // The site drops the focus while the window loses it, and then the browser sends `blur` but no `focusout`.
  const onBlur = (event: FocusEvent) => {
    if (!box?.contains(event.target as Node) || box.contains(event.relatedTarget as Node | null)) return
    setBox(null)
    update()
  }

  const choose = (on: boolean) => {
    if (!box || !game) return
    override = on
    update()
  }

  win.addEventListener('message', onMessage)
  doc.addEventListener('focusin', onFocusIn, true)
  doc.addEventListener('blur', onBlur, true)
  syncGame()
  openAt(doc.activeElement)

  return {
    flip: () => {
      flipped = true
      choose(!isOn())
    },
    showAll: () => choose(false),
    used: () => flipped,
    refresh() {
      if (stopped) return
      generation++
      replies.clear()
      stale = false
      // The old list stays up until the new one is there. With the filter off, it is asked for when next on.
      if (!isOn()) reply = null
      else if (game && item) void ask({ type: 'itemMods', game, item })
    },
    routeChanged: () => update(),
    settingsChanged: () => update(),
    stop() {
      stopped = true
      win.removeEventListener('message', onMessage)
      doc.removeEventListener('focusin', onFocusIn, true)
      doc.removeEventListener('blur', onBlur, true)
      postHide(null)
    },
  }
}
