import { isStatTiersRequest, type StatTiersRequest } from '../background/mod-tiers'
import { type MessageKey, t } from '../messages'
import type { ItemRef } from '../mod-pools/resolve'
import type { StatTiersReply, TierGroup } from '../mod-tiers/resolve'
import { STAT_FIELD_EVENT, type StatFieldMessage } from '../page/messages'
import type { Game } from '../site/location'
import type { SearchedNumbers } from '../mod-tiers/searched-numbers'
import { knownFields } from './item-mods'
import { minMax, setNumber } from './number-fields'
import type { TierList } from './tier-list'
import {
  coverBoth,
  createTierPicker,
  type ListKey,
  listKeyOf,
  type PickerRow,
  type TierPicker,
  tiersBeside,
} from './tier-picker'

/** What the page script counts by. */
export const MIN_MAX = 'input.minmax'
/** More than the stats of most searches: each of them is asked for, to know which boxes have tiers. */
const MAX_REPLIES = 100

/** Keys that do nothing by themselves. A French keyboard needs Shift for a digit. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock'])
/** Keys of ours that go on while they are held. */
const REPEATING = new Set(['ArrowUp', 'ArrowDown', 'Backspace'])

const NOTES: Record<Exclude<StatTiersReply['status'], 'tiers'>, MessageKey> = {
  none: 'tier_entry_none',
  unique: 'tier_entry_unique',
  unavailable: 'tier_entry_unavailable',
}

export interface TierEntryDeps {
  /** The setting, on a trade page. */
  on(): boolean
  /** Null off trade pages. */
  game(): Game | null
  /** Asks the background which tiers a stat has on an item. */
  request(m: StatTiersRequest): Promise<unknown>
  /** The numbers that the boxes of a stat now have from a tier. */
  onPick?: SearchedNumbers['picked']
  list: TierList
}

export interface TierEntry {
  /** A click on a row of the list. */
  pick(row: PickerRow): void
  /** A press on the chevron of a box: opens its list, or closes it. */
  press(box: HTMLInputElement): void
  /** Whether a stat has tiers on an item. */
  has(statId: string, item: ItemRef): Promise<boolean>
  routeChanged(): void
  settingsChanged(): void
  stop(): void
}

/** What a box got from a tier. */
interface Pick {
  tier: PickerRow['tier']
  value: number
}

/** What is known of a row, for as long as it has the same stat and the same item is selected. */
interface RowMemory {
  key: string
  /** The list that was picked from last. */
  last: ListKey | null
  /** For min and max. */
  picks: [Pick | null, Pick | null]
}

/** The box with the focus. */
interface Field {
  box: HTMLInputElement
  game: Game
  statId: string
  /** Its game, stat and item. */
  key: string
  memory: RowMemory
  reply: StatTiersReply | null
  /** The last thing done here was to pick a tier. */
  picked: boolean
  /** What to do when the reply comes, if not a `t`. */
  opens: Opening | null
}

/** Without a `t`: the list comes along from the other box, or the chevron was pressed. */
type Opening = 'along' | 'chevron'

interface OpenList {
  kind: 'list'
  groups: TierGroup[]
  picker: TierPicker
  /** It came without a `t`: until one, or an arrow, the keyboard is for the box. */
  isIdle: boolean
}

type Open =
  /** `t` came before the reply. */
  { kind: 'loading'; digits: string } | { kind: 'note' } | OpenList

const isText = (v: unknown): boolean => typeof v === 'string'
const isTextOrNull = (v: unknown): boolean => v === null || isText(v)
const isFullList = (v: unknown, isEntry: (entry: Record<string, unknown>) => boolean): boolean =>
  Array.isArray(v) && v.length > 0 && v.every((entry) => typeof entry === 'object' && entry !== null && isEntry(entry))

function isReply(v: unknown): v is StatTiersReply {
  if (typeof v !== 'object' || v === null) return false
  const { status, groups } = v as Record<string, unknown>
  if (status !== 'tiers') return isText(status) && Object.hasOwn(NOTES, status as string)
  return isFullList(
    groups,
    (group) =>
      isTextOrNull(group.label) &&
      isFullList(
        group.sections,
        (section) =>
          (section.affix === 'prefix' || section.affix === 'suffix') &&
          isTextOrNull(section.with) &&
          isTextOrNull(section.source) &&
          isFullList(
            section.tiers,
            ({ tier, name, ilvl, min, max, text }) =>
              [tier, ilvl, min, max].every(Number.isFinite) && isText(name) && isText(text),
          ),
      ),
  )
}

/** By what the key types. Where that is no Latin letter, by its place on the keyboard. */
const isT = ({ key, code }: KeyboardEvent): boolean =>
  key === 't' || key === 'T' || (code === 'KeyT' && !/\p{Script=Latin}/u.test(key))

/** The group's own boxes are in its header, and item properties have a class. Whatever the page says of those, they stay. */
export const canBeOurs = (el: Element | null): el is HTMLInputElement =>
  el !== null && el.matches(`.filter-group-body ${MIN_MAX}`) && !el.closest('.filter-property')

const numberIn = (box: HTMLInputElement): number | null => {
  const value = Number(box.value)
  return box.value === '' || Number.isNaN(value) ? null : value
}

/**
 * Typing `t` in a stat's min or max box opens its tiers; a pick fills in the number. The page script
 * (src/page/stat-field.ts) says which stat a box is for when it gets the focus, and the background knows the tiers.
 * It only fills in the form: searching stays with the user. A key that isn't ours is left to the page untouched.
 */
export function startTierEntry(win: Window, deps: TierEntryDeps): TierEntry {
  const doc = win.document
  let field: Field | null = null
  let open: Open | null = null
  /** The page script has said what `field` is for since this was last set to false. */
  let answered = false
  const memories = new WeakMap<Element, RowMemory>()
  const replies = new Map<string, Promise<StatTiersReply>>()
  /** Keys whose press was ours and that are still down. The page may not see the rest of that press either. */
  const taken = new Set<string>()
  /** What the mouse is down on. */
  let pressed: EventTarget | null = null
  /** The other box of the row, when the focus goes there straight from a list or a pick. */
  let next: HTMLInputElement | null = null

  // --- The list ---

  // The site can take the box away without a `focusout`. When the whole row goes, the list goes with it.
  const boxGone = new MutationObserver(() => {
    if (field && !field.box.isConnected) leave()
  })

  const close = () => {
    if (!open) return
    open = null
    boxGone.disconnect()
    deps.list.remove()
  }

  const leave = () => {
    close()
    field = null
  }

  const render = () => {
    if (!field || !open || open.kind === 'note') return
    if (open.kind === 'loading') {
      deps.list.render(field.box, { note: t('tier_entry_loading'), typed: `t${open.digits}` })
    } else {
      const view = open.picker.view()
      deps.list.render(field.box, {
        groups: open.groups,
        view: open.isIdle ? { ...view, typed: '', active: -1 } : view,
      })
    }
  }

  /** The other box of the row, and the tier that was picked for it, unless its number was changed by hand since. */
  const besides = ({ box, memory }: Field) => {
    const boxes = minMax(box)
    const end = boxes[1] === box ? 1 : 0
    const other = end === 0 ? 1 : 0
    const value = boxes[other] ? numberIn(boxes[other]) : null
    const otherPick = memory.picks[other]
    return { end, other, otherBox: boxes[other], value, kept: otherPick?.value === value ? otherPick : null } as const
  }

  /** The tiers to choose from, or why there are none. */
  const choices = (at: Field, reply: StatTiersReply): TierGroup[] | MessageKey => {
    if (reply.status !== 'tiers') return NOTES[reply.status]
    const { end, value, kept } = besides(at)
    if (value === null) return reply.groups
    const groups = tiersBeside(reply.groups, end === 0 ? 'min' : 'max', { value, isPick: kept !== null })
    return groups.length ? groups : 'tier_entry_none_fit'
  }

  /** Shows what the reply says, with these digits typed already. */
  const show = (at: Field, reply: StatTiersReply, digits: string, opening: Opening | null = null) => {
    const { box, memory } = at
    const groups = choices(at, reply)
    if (typeof groups === 'string') {
      // Nobody asked.
      if (opening === 'along') return
      open = { kind: 'note' }
      deps.list.render(box, { note: t(groups) })
      return
    }
    const picker = createTierPicker(groups, { last: memory.last, value: numberIn(box) })
    open = { kind: 'list', groups, picker, isIdle: opening !== null }
    // All of it first: the side of the row that it opens on is chosen by its full height.
    render()
    if (!digits) return
    for (const digit of digits) picker.digit(digit)
    render()
  }

  const start = (at: Field, opening: Opening | null = null) => {
    if (at.reply) show(at, at.reply, '', opening)
    else if (opening) at.opens = opening
    else {
      open = { kind: 'loading', digits: '' }
      render()
    }
    if (open && at.box.parentElement) boxGone.observe(at.box.parentElement, { childList: true })
  }

  const pick = (row: PickerRow) => {
    if (!field || open?.kind !== 'list') return
    const { box, game, statId, memory } = field
    memory.last = listKeyOf(open.groups, row)
    close()

    const { end, other, otherBox, kept } = besides(field)
    const range = kept ? coverBoth(row.tier, kept.tier) : row.tier
    const values = [range.min, range.max]
    memory.picks[end] = { tier: row.tier, value: values[end] }
    memory.picks[other] = kept && { tier: kept.tier, value: values[other] }
    setNumber(box, String(values[end]))
    if (kept) setNumber(otherBox, String(values[other]))
    field.picked = true
    deps.onPick?.(game, statId, { min: memory.picks[0]?.value, max: memory.picks[1]?.value })
  }

  // --- Keys ---

  const take = (e: KeyboardEvent) => {
    taken.add(e.code || e.key)
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  /** A key while a list is open that came without a `t`. */
  const onIdleKey = (e: KeyboardEvent, now: OpenList) => {
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown':
        take(e)
        now.isIdle = false
        if (now.picker.view().active < 0) now.picker.move(1)
        return render()
      case 'Escape':
        take(e)
        return close()
      case 'Tab':
        // It may go back to the box that the list came from.
        return
      default:
        close()
    }
  }

  /** A key while the list, or the wait for it, is open. */
  const onListKey = (e: KeyboardEvent, now: Exclude<Open, { kind: 'note' }>) => {
    const picker = now.kind === 'list' ? now.picker : null
    if (/^\d$/.test(e.key)) {
      take(e)
      if (now.kind === 'list') now.picker.digit(e.key)
      else now.digits += e.key
      return render()
    }
    switch (e.key) {
      case 'Backspace': {
        take(e)
        let left: boolean
        if (now.kind === 'list') left = now.picker.backspace()
        else {
          left = now.digits !== ''
          now.digits = now.digits.slice(0, -1)
        }
        return left ? render() : close()
      }
      case 'ArrowUp':
      case 'ArrowDown':
        take(e)
        picker?.move(e.key === 'ArrowUp' ? -1 : 1)
        return render()
      case 'Enter': {
        take(e)
        const row = picker?.picked()
        return row ? pick(row) : undefined
      }
      case 'Tab': {
        const row = picker?.picked()
        if (!row) return
        // The browser still moves the focus.
        e.stopImmediatePropagation()
        return pick(row)
      }
      case 'Escape':
        take(e)
        return close()
      default:
        close()
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const id = e.code || e.key
    // Held since a press that was ours: the site would search on the repeats of the Enter that picked a tier.
    if (e.repeat && taken.has(id)) {
      take(e)
      if (!open || !REPEATING.has(e.key)) return
    } else taken.delete(id)

    const isShortcut = e.isComposing || e.ctrlKey || e.altKey || e.metaKey
    const isOpening = open?.kind === 'list' && open.isIdle && isT(e) && !isShortcut
    if (open && !isOpening) {
      if (e.target !== field?.box || MODIFIERS.has(e.key)) return
      if (isShortcut || open.kind === 'note') close()
      else if (open.kind === 'list' && open.isIdle) onIdleKey(e, open)
      else onListKey(e, open)
      return
    }
    const box = e.target as Element | null
    if (isShortcut || !isT(e) || !deps.on() || !canBeOurs(box)) return
    const at = askPage(box)
    if (!at) return
    take(e)
    start(at)
  }

  const onKeyUp = (e: KeyboardEvent) => {
    if (!taken.delete(e.code || e.key)) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  // --- The box with the focus ---

  /** The route can be ahead of `routeChanged`. */
  const usable = (at: Field) => deps.on() && deps.game() === at.game

  const load = async (question: StatTiersRequest): Promise<StatTiersReply> => {
    try {
      const raw = await deps.request(question)
      if (isReply(raw)) return raw
    } catch {
      // no background, or the extension was updated under the page
    }
    return { status: 'unavailable' }
  }

  const keyOf = ({ game, statId, item }: StatTiersRequest) => JSON.stringify([game, statId, item])

  const ask = (question: StatTiersRequest): Promise<StatTiersReply> => {
    const key = keyOf(question)
    const known = replies.get(key)
    if (known) return known
    const answer = load(question)
    replies.set(key, answer)
    if (replies.size > MAX_REPLIES) replies.delete(replies.keys().next().value!)
    void answer.then(({ status }) => {
      // Worth another try, the next time a box gets the focus.
      if (status === 'unavailable' && replies.get(key) === answer) replies.delete(key)
    })
    return answer
  }

  const setField = (box: HTMLInputElement, question: StatTiersRequest) => {
    const { game } = question
    const key = keyOf(question)
    if (field?.box === box && field.key === key) return
    leave()
    const isNext = next === box
    next = null
    const row = box.closest('.filter')
    if (!row) return
    let memory = memories.get(row)
    const comesAlong = isNext && memory?.key === key
    if (memory?.key !== key) memories.set(row, (memory = { key, last: null, picks: [null, null] }))
    const mine: Field = {
      box,
      game,
      statId: question.statId,
      key,
      memory,
      reply: null,
      picked: false,
      opens: comesAlong ? 'along' : null,
    }
    field = mine
    void ask(question).then((reply) => {
      if (field !== mine) return
      mine.reply = reply
      if (open?.kind === 'loading') show(mine, reply, open.digits)
      else if (mine.opens && !open) start(mine, mine.opens)
    })
  }

  /**
   * Has the page script say what the box is for, and returns that. The site can give a row another stat without a new
   * focus, on the browser's Back for one, so an earlier answer won't do. The event doesn't bubble: the site's own
   * listeners above the box don't get it.
   */
  const askPage = (box: HTMLInputElement): Field | null => {
    answered = false
    box.dispatchEvent(new FocusEvent('focusin'))
    if (!answered) leave()
    return field
  }

  const press = (box: HTMLInputElement) => {
    if (open && field?.box === box) return close()
    if (doc.activeElement !== box) box.focus()
    // As after a click on the box with drag to change: a number that is typed now replaces the one there.
    box.select()
    const at = askPage(box)
    if (at) start(at, 'chevron')
  }

  /** The page can forge these. */
  const onStatField = (event: Event) => {
    const { detail } = event as CustomEvent<unknown>
    if (typeof detail !== 'string' || !deps.on()) return
    let data: Partial<Record<keyof StatFieldMessage, unknown>> | null
    try {
      data = JSON.parse(detail)
    } catch {
      return
    }
    const { at, statId, item } = data ?? {}
    const question = { type: 'statTiers', game: deps.game(), statId, item }
    if (!isStatTiersRequest(question) || !Number.isInteger(at)) return
    const box = doc.activeElement
    if (!canBeOurs(box) || doc.querySelectorAll(MIN_MAX)[at as number] !== box) return
    setField(box, { ...question, item: knownFields(question.item) })
    answered = true
  }

  const onFocusOut = (e: FocusEvent) => {
    if (e.target !== field?.box) return
    // With drag to change, a press takes the focus from one box, and only its end gives it to the other.
    const to = e.relatedTarget ?? pressed
    const { otherBox } = besides(field)
    const goesOn = to === otherBox && (field.picked || open?.kind === 'list')
    leave()
    next = goesOn ? otherBox : null
  }

  /** On the window, to be ahead of number-fields.ts. */
  const onMouse = (e: MouseEvent) => {
    pressed = e.type === 'mousedown' ? e.target : null
    if (pressed) next = null
  }

  const onInput = (e: Event) => {
    // Also a drag that began as a press on the other box.
    next = null
    if (e.target !== field?.box) return
    // The wheel, a paste: the player has gone on without the list.
    field.picked = false
    close()
  }

  const settingsChanged = () => {
    if (field && !usable(field)) leave()
  }

  doc.addEventListener(STAT_FIELD_EVENT, onStatField)
  doc.addEventListener('keydown', onKeyDown, true)
  doc.addEventListener('keyup', onKeyUp, true)
  doc.addEventListener('focusout', onFocusOut, true)
  doc.addEventListener('input', onInput, true)
  win.addEventListener('mousedown', onMouse, true)
  win.addEventListener('mouseup', onMouse, true)

  return {
    pick,
    press,
    async has(statId, item) {
      const question = { type: 'statTiers', game: deps.game(), statId, item }
      if (!isStatTiersRequest(question)) return false
      return (await ask({ ...question, item: knownFields(item) })).status === 'tiers'
    },
    routeChanged() {
      close()
      settingsChanged()
    },
    settingsChanged,
    stop() {
      leave()
      doc.removeEventListener(STAT_FIELD_EVENT, onStatField)
      doc.removeEventListener('keydown', onKeyDown, true)
      doc.removeEventListener('keyup', onKeyUp, true)
      doc.removeEventListener('focusout', onFocusOut, true)
      doc.removeEventListener('input', onInput, true)
      win.removeEventListener('mousedown', onMouse, true)
      win.removeEventListener('mouseup', onMouse, true)
    },
  }
}
