import { type Roll, type SearchValue, searchValue } from '../listings/search-value'
import { FORM_ANSWER_EVENT, FORM_ASK_EVENT, type FormAnswer, type StatIds, type StatUse, statUse } from './messages'
import { takeOver } from './take-over'
import { field, findStore, type Store } from './vue'

/**
 * The page-world half of adding mods to the search from a listing. It changes the site's search form the way the
 * site's own stat filters do: a commit on the store, then `save`, which updates the address and the saved form.
 * It never searches.
 */

/** On `window`: the stop function of the copy that runs. */
export const FORM_STOP_KEY = '__scalpelTradeStopSearchForm'

interface Filter {
  id: string
  value?: Record<string, unknown>
  disabled?: boolean
}

interface Group {
  type: string
  filters: Filter[]
  disabled?: boolean
}

type FormStore = Store & { commit(mutation: string, payload: unknown): void }

/** The site's root component. */
interface Root {
  save(changed: boolean): void
  static_: { knownStatsFlat: Record<string, { text: string; option?: unknown } | undefined> }
}

interface Form {
  store: FormStore
  root: Root
}

const isGroups = (stats: unknown): stats is Group[] =>
  Array.isArray(stats) &&
  stats.every((group) => {
    const filters = field(group, 'filters')
    return Array.isArray(filters) && filters.every((filter) => typeof field(filter, 'id') === 'string')
  })

/** Only one component has `save`. */
function findRoot(app: Element): Root | null {
  const stack = [field(app, '_vnode')]
  while (stack.length) {
    const vnode = stack.pop()
    const component = field(vnode, 'component')
    if (component) {
      const proxy = field(component, 'proxy')
      if (typeof field(proxy, 'save') === 'function' && field(field(proxy, 'static_'), 'knownStatsFlat'))
        return proxy as Root
      stack.push(field(component, 'subTree'))
    } else {
      const children = field(vnode, 'children')
      if (Array.isArray(children)) for (const child of children) stack.push(child)
    }
  }
  return null
}

/** Looked up each time: the app may mount again. The page has other Vue apps without a store. */
function findForm(doc: Document): Form | null {
  for (const app of doc.querySelectorAll('[data-v-app]')) {
    const store = findStore(app)
    if (!store) continue
    const root = typeof field(store, 'commit') === 'function' ? findRoot(app) : null
    return root && isGroups(statsOf(store)) ? { store: store as FormStore, root } : null
  }
  return null
}

const statsOf = (store: Store) => field(field(store.state, 'persistent'), 'stats') as Group[]

const isOn = (group: Group) => group.disabled !== true
/** The search leaves out what matches a "not" group. */
const isWanted = (group: Group) => isOn(group) && group.type !== 'not'
const isUnwanted = (group: Group) => isOn(group) && group.type === 'not'

const statIds = (groups: Group[]): StatIds => {
  const idsOf = (accept: (group: Group) => boolean) => [
    ...new Set(
      groups.filter(accept).flatMap((group) => group.filters.filter((f) => f.disabled !== true).map((f) => f.id)),
    ),
  ]
  return { on: idsOf(isWanted), not: idsOf(isUnwanted) }
}

const isRolls = (rolls: unknown): rolls is Roll[][] =>
  Array.isArray(rolls) &&
  rolls.every(
    (mod) =>
      Array.isArray(mod) &&
      mod.every((roll) => Number.isFinite(field(roll, 'min')) && Number.isFinite(field(roll, 'max'))),
  )

/** The numbers of a filter. A weight group's filter has a weight too, which other groups don't take. */
const numbersOf = ({ value }: Filter): SearchValue => {
  const { min, max } = (value ?? {}) as SearchValue
  return { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }
}

const sameNumbers = (a: SearchValue, b: SearchValue) => a.min === b.min && a.max === b.max

/** A filter as it was, and the look of its group. */
interface Was {
  group: number
  index: number
  type: string
  on: boolean
  filter: Filter
}
const lookOf = (group: Group) => ({ type: group.type, on: isOn(group) })

/** What clicks did with a stat since the last search, and what the form had before them. */
interface Change {
  from: StatUse
  to: StatUse
  was: Was[]
  /** The numbers were ours. */
  ours?: SearchValue
}

/** Returns the stop function. An earlier copy in the same page is stopped first. */
export function startSearchForm(win: Window): () => void {
  const claim = takeOver(win, FORM_STOP_KEY)
  const doc = win.document
  /** stat id -> the numbers we gave it, and those the player had when it was taken out. */
  const given = new Map<string, SearchValue>()
  const kept = new Map<string, SearchValue>()
  /** The way back to what it was before the clicks puts exactly that back. */
  const pending = new Map<string, Change>()
  /** The groups that we added. */
  const made = new WeakSet<Group>()

  /** Where the stat is in groups that `accept` takes, last first: taking one out doesn't move the next. */
  const placesOf = (store: Store, statId: string, accept: (group: Group) => boolean) =>
    statsOf(store)
      .flatMap((g, group) =>
        accept(g)
          ? g.filters.map((filter, index) => ({ group, index, filter })).filter((p) => p.filter.id === statId)
          : [],
      )
      .reverse()

  const wasOf = (store: Store, statId: string): Was[] =>
    placesOf(store, statId, () => true)
      .reverse()
      .map(({ group, index, filter }) => ({ group, index, ...lookOf(statsOf(store)[group]), filter: copy(filter) }))

  const takeOut = (store: FormStore, places: Array<{ group: number; index: number }>) => {
    for (const { group, index } of places) store.commit('removeStatFilter', { group, index })
  }

  /** The site can only add at the end, so the ones after it move up. */
  const insert = (store: FormStore, group: number, index: number, filter: Filter) => {
    const after = statsOf(store)[group].filters.slice(index).map(copy)
    for (const [i, value] of [filter, ...after].entries())
      store.commit('setStatFilter', { group, value, ...(i < after.length ? { index: index + i } : {}) })
  }

  /** False when the player changed the groups since. */
  const undo = (store: FormStore, statId: string, { was, ours }: Change): boolean => {
    const groups = statsOf(store)
    const isSame = ({ group, type, on }: Was) => {
      const now = groups[group] && lookOf(groups[group])
      return now?.type === type && now.on === on
    }
    if (!was.every(isSame)) return false
    takeOut(
      store,
      placesOf(store, statId, () => true),
    )
    for (const { group, index, filter } of was) insert(store, group, index, filter)
    if (ours) given.set(statId, ours)
    return true
  }

  /** A group of ours that is empty again goes away, unless an undo needs it. The last one only: the others would move. */
  const tidy = (store: FormStore) => {
    const isNeeded = (at: number) => [...pending.values()].some(({ was }) => was.some(({ group }) => group === at))
    for (let at = statsOf(store).length - 1; at >= 0; at--) {
      const group = statsOf(store)[at]
      if (!made.has(group) || group.filters.length || isNeeded(at)) return
      store.commit('removeStatGroup', { group: at })
    }
  }

  /** Switches on the filter that such a group has, else makes one. */
  const put = (store: FormStore, statId: string, type: 'and' | 'not', value: () => Record<string, unknown>) => {
    const off = placesOf(store, statId, type === 'not' ? isUnwanted : isWanted).at(-1)
    if (off) {
      const { group, index, filter } = off
      store.commit('setStatFilter', { group, index, value: { ...copy(filter), disabled: false } })
      return
    }
    let group = statsOf(store).findIndex((g) => isOn(g) && g.type === type)
    if (group < 0) {
      store.commit('pushStatGroup', { type, filters: [] })
      group = statsOf(store).length - 1
      made.add(statsOf(store)[group])
    }
    store.commit('setStatFilter', { group, value: { id: statId, value: value(), disabled: false } })
  }

  /** Keeps the player's numbers for the next +. Returns the numbers when they are ours. */
  const leave = (statId: string, filter: Filter): SearchValue | undefined => {
    const numbers = numbersOf(filter)
    const added = given.get(statId)
    const ours = added && sameNumbers(added, numbers) ? added : undefined
    // Our own numbers were for one listing. The next + may be on another.
    if (ours || sameNumbers(numbers, {})) kept.delete(statId)
    else kept.set(statId, numbers)
    given.delete(statId)
    return ours
  }

  /** False when the form has it that way already. `value` is for a new filter in an And group. */
  const change = (store: FormStore, statId: string, to: StatUse, value: () => SearchValue): boolean => {
    const use = () => statUse(statIds(statsOf(store)), statId)
    const from = use()
    if (from === to) return false
    const wanted = placesOf(store, statId, isWanted)
    const isActive = (p: { filter: Filter }) => p.filter.disabled !== true
    const first = from === 'in' ? wanted.filter(isActive).at(-1) : undefined
    const ours = first && leave(statId, first.filter)

    const last = pending.get(statId)
    // Else the player changed it since.
    let start = last?.to === from ? last : undefined
    pending.delete(statId)
    if (start?.from === to) {
      if (undo(store, statId, start)) {
        tidy(store)
        return true
      }
      start = undefined
    }
    start ??= { from, to, was: wasOf(store, statId), ours }

    if (from === 'in') takeOut(store, wanted)
    // Else the search would want it and leave it out at the same time.
    if (from === 'not') takeOut(store, placesOf(store, statId, isUnwanted).filter(isActive))
    if (to === 'in') put(store, statId, 'and', () => ({ ...(kept.get(statId) ?? value()) }))
    // Without numbers: no item with the mod, whatever its roll.
    if (to === 'not' && use() !== 'not') put(store, statId, 'not', () => ({}))
    pending.set(statId, { ...start, to: use() })
    tidy(store)
    return true
  }

  const valueFor = ({ root }: Form, statId: string, text: string, rolls: Roll[][]): SearchValue => {
    const stat = root.static_.knownStatsFlat[statId]
    // A stat with a list of options has no number.
    const value = stat && !stat.option ? searchValue(text, stat.text, rolls) : {}
    given.set(statId, value)
    return value
  }

  const answer = (ask: unknown): FormAnswer | null => {
    const kind = field(ask, 'kind')
    if (kind === 'searched') {
      const [on, not] = [field(ask, 'on'), field(ask, 'not')]
      const ids = Array.isArray(on) && Array.isArray(not) ? { on, not } : null
      for (const [id, { to }] of pending) if (!ids || statUse(ids, id) === to) pending.delete(id)
    }
    const form = findForm(doc)
    if (!form) return null
    const statId = field(ask, 'statId')
    const { knownStatsFlat } = form.root.static_
    const known = typeof statId === 'string' && Object.hasOwn(knownStatsFlat, statId)
    if (known) {
      const text = field(ask, 'text')
      const rolls = field(ask, 'rolls')
      const to =
        kind === 'add' && typeof text === 'string' && isRolls(rolls)
          ? 'in'
          : kind === 'not'
            ? 'not'
            : kind === 'remove'
              ? 'out'
              : null
      const value = () => valueFor(form, statId, text as string, rolls as Roll[][])
      if (to && change(form.store, statId, to, value)) form.root.save(true)
    }
    return { ...statIds(statsOf(form.store)), known }
  }

  const onAsk = (event: Event) => {
    try {
      const detail = answer(JSON.parse((event as CustomEvent<string>).detail))
      if (detail) doc.dispatchEvent(new CustomEvent(FORM_ANSWER_EVENT, { detail: JSON.stringify(detail) }))
    } catch {
      // No answer says it. The page must never see an error from here.
    }
  }

  doc.addEventListener(FORM_ASK_EVENT, onAsk)
  return claim(() => doc.removeEventListener(FORM_ASK_EVENT, onAsk))
}

/** The store's own objects are reactive, and they must not end up in it twice. */
const copy = (filter: Filter): Filter => JSON.parse(JSON.stringify(filter))
