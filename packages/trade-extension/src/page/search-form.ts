import { type Roll, type SearchValue, searchValue } from '../listings/search-value'
import { FORM_ANSWER_EVENT, FORM_ASK_EVENT, type FormAnswer } from './messages'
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

const statsOn = (groups: Group[]) => [
  ...new Set(
    groups.filter(isWanted).flatMap((group) => group.filters.filter((f) => f.disabled !== true).map((f) => f.id)),
  ),
]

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
  type: string
  on: boolean
  filter: Filter
}
const lookOf = (group: Group) => ({ type: group.type, on: isOn(group) })

/** Returns the stop function. An earlier copy in the same page is stopped first. */
export function startSearchForm(win: Window): () => void {
  const claim = takeOver(win, FORM_STOP_KEY)
  const doc = win.document
  /** stat id -> the numbers we gave it, and those the player had when it was taken out. */
  const given = new Map<string, SearchValue>()
  const kept = new Map<string, SearchValue>()
  /** The clicks since the last search, with what the form had before. The opposite click puts exactly that back. */
  const pending = new Map<string, { kind: 'add' | 'remove'; was: Was[]; ours?: SearchValue }>()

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
      .map(({ group, filter }) => ({ group, ...lookOf(statsOf(store)[group]), filter: copy(filter) }))

  /** False when there is nothing to undo, or when the player changed the groups since. */
  const undo = (store: FormStore, statId: string, kind: 'add' | 'remove'): boolean => {
    const change = pending.get(statId)
    if (!change || change.kind === kind) return false
    pending.delete(statId)
    const groups = statsOf(store)
    const isSame = ({ group, type, on }: Was) => {
      const now = groups[group] && lookOf(groups[group])
      return now?.type === type && now.on === on
    }
    if (!change.was.every(isSame)) return false
    for (const { group, index } of placesOf(store, statId, () => true))
      store.commit('removeStatFilter', { group, index })
    for (const { group, filter } of change.was) store.commit('setStatFilter', { group, value: filter })
    if (change.ours) given.set(statId, change.ours)
    return true
  }

  const add = ({ store, root }: Form, statId: string, text: string, rolls: Roll[][]): boolean => {
    if (undo(store, statId, 'add')) return true
    const was = wasOf(store, statId)
    // Else the search would want it and leave it out at the same time.
    const unwanted = placesOf(store, statId, (g) => isOn(g) && g.type === 'not').filter(
      (p) => p.filter.disabled !== true,
    )
    for (const { group, index } of unwanted) store.commit('removeStatFilter', { group, index })

    if (statsOn(statsOf(store)).includes(statId)) return unwanted.length > 0
    pending.set(statId, { kind: 'add', was })
    const off = placesOf(store, statId, isWanted).at(-1)
    if (off) {
      const { group, index, filter } = off
      store.commit('setStatFilter', { group, index, value: { ...copy(filter), disabled: false } })
      return true
    }

    let group = statsOf(store).findIndex((g) => isOn(g) && g.type === 'and')
    if (group < 0) {
      store.commit('pushStatGroup', { type: 'and', filters: [] })
      group = statsOf(store).length - 1
    }
    const stat = root.static_.knownStatsFlat[statId]
    // A stat with a list of options has no number.
    const value = kept.get(statId) ?? (stat && !stat.option ? searchValue(text, stat.text, rolls) : {})
    if (!kept.has(statId)) given.set(statId, value)
    store.commit('setStatFilter', { group, value: { id: statId, value: { ...value }, disabled: false } })
    return true
  }

  const remove = ({ store }: Form, statId: string): boolean => {
    const places = placesOf(store, statId, isWanted)
    const first = places.filter((p) => p.filter.disabled !== true).at(-1) ?? places.at(-1)
    if (!first) return false
    const numbers = numbersOf(first.filter)
    const added = given.get(statId)
    const ours = added && sameNumbers(added, numbers) ? added : undefined
    // Our own numbers were for one listing. The next + may be on another.
    if (ours || sameNumbers(numbers, {})) kept.delete(statId)
    else kept.set(statId, numbers)
    given.delete(statId)
    if (undo(store, statId, 'remove')) return true
    pending.set(statId, { kind: 'remove', was: wasOf(store, statId), ours })
    for (const { group, index } of places) store.commit('removeStatFilter', { group, index })
    return true
  }

  const answer = (ask: unknown): FormAnswer | null => {
    const kind = field(ask, 'kind')
    if (kind === 'searched') {
      const on = field(ask, 'on')
      for (const [id, change] of pending)
        if (!Array.isArray(on) || on.includes(id) === (change.kind === 'add')) pending.delete(id)
    }
    const form = findForm(doc)
    if (!form) return null
    const statId = field(ask, 'statId')
    const { knownStatsFlat } = form.root.static_
    const known = typeof statId === 'string' && Object.hasOwn(knownStatsFlat, statId)
    if (known && (kind === 'add' || kind === 'remove')) {
      const text = field(ask, 'text')
      const rolls = field(ask, 'rolls')
      const changed =
        kind === 'remove'
          ? remove(form, statId)
          : kind === 'add' && typeof text === 'string' && isRolls(rolls) && add(form, statId, text, rolls)
      if (changed) form.root.save(true)
    }
    return { on: statsOn(statsOf(form.store)), known }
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
