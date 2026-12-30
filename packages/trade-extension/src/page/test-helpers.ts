import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const fixture = new DOMParser().parseFromString(
  readFileSync(join(process.cwd(), 'packages/trade-extension/test/fixtures/poe1/results.html'), 'utf8'),
  'text/html',
)
const BOX = '.multiselect.filter-select-mutate'

export const entry = (id: string) => ({ id, text: id, type: 'explicit' })
export const statOptions = () => [
  { label: 'Pseudo', entries: [entry('pseudo.life')] },
  {
    label: 'Explicit',
    icon: 'x',
    entries: [entry('explicit.mana'), entry('explicit.armour')],
  },
]
export type Options = ReturnType<typeof statOptions>

export interface Persistent {
  name?: unknown
  type?: unknown
  filters?: {
    type_filters?: {
      filters?: { category?: { option: string }; rarity?: { option: string } }
      disabled?: boolean
    }
  }
}

export interface StatGroup {
  type: 'and' | 'weight' | 'count'
  /** The stat of each row. */
  ids: string[]
}

const element = (html: string): HTMLElement => {
  const holder = document.createElement('div')
  holder.innerHTML = html
  return holder.firstElementChild as HTMLElement
}
const numberBox = (kind: string, placeholder: string) =>
  `<input type="number" class="form-control ${kind}" placeholder="${placeholder}">`
const MIN_MAX = numberBox('minmax', 'min') + numberBox('minmax', 'max')

/** A group of stat filters as the site draws it. A weight or count group has its own min and max in its header. */
function statGroup({ type, ids }: StatGroup) {
  const el = element(
    `<div class="filter-group expanded">
      <div class="filter-group-header"><div class="filter"><span class="filter-body">${type === 'and' ? '' : MIN_MAX}</span></div></div>
      <div class="filter-group-body"><div class="filter filter-padded"></div></div>
    </div>`,
  )
  const body = el.lastElementChild as HTMLElement
  const rows = ids.map((id) => {
    const weight = type === 'weight' ? numberBox('weight', 'weight') : ''
    const row = element(`<div class="filter full-span"><span class="filter-body">${weight}${MIN_MAX}</span></div>`)
    body.insertBefore(row, body.lastElementChild)
    const [min, max] = row.querySelectorAll<HTMLInputElement>('input.minmax')
    const filter = { id, text: id, disabled: false, mutable: true, removable: true, minMax: true, group: type }
    const component = {
      props: { filter, index: 0 } as Record<string, unknown>,
      subTree: { el: row, children: [] as unknown[] },
    }
    return { el: row, component, min, max, weight: row.querySelector<HTMLInputElement>('input.weight') }
  })
  return { el, header: [...el.querySelectorAll<HTMLInputElement>('.filter-group-header input')], rows }
}

/**
 * A production Vue app as the page script sees it: a root with `_vnode`, the store, one component per box
 * and one per stat row.
 */
export function mountSite(persistent: Persistent = {}, { boxes = 1, store = true, stats = [] as StatGroup[] } = {}) {
  const page = document.createElement('div')
  page.innerHTML = fixture.body.innerHTML
  const root = page.querySelector('#trade') as HTMLElement
  // The site's second app holds its toasts and has no store.
  const toasts = page.querySelector('[data-v-app]:not(#trade)') as HTMLElement
  Object.assign(toasts, {
    _vnode: { component: { props: {}, subTree: { el: toasts, children: [] } } },
    __vue_app__: { config: { globalProperties: {} } },
  })
  const first = root.querySelector(BOX) as HTMLElement
  for (let i = 1; i < boxes; i++) first.parentElement?.append(first.cloneNode(true))
  const els = [...root.querySelectorAll<HTMLElement>(BOX)]
  const components = els.map((el) => ({
    props: { options: statOptions() as unknown },
    subTree: { el, children: ['text', null] },
  }))
  // Each box sits in a wrapper component with the same root element, which must not be taken for it.
  const vnodes = els.map((el, i) => ({
    el,
    component: {
      props: { label: 'wrapper' },
      subTree: { el, component: components[i] },
    },
  }))
  const groups = stats.map(statGroup)
  if (groups.length) {
    const pane = element('<div class="search-advanced-pane brown"></div>')
    pane.append(...groups.map((group) => group.el))
    root.querySelector('.search-advanced-items')?.append(pane)
  }
  const rowVnodes = groups.flatMap((group) => group.rows.map(({ el, component }) => ({ el, component })))
  const state = { persistent }
  const watchers = new Set<() => void>()
  const $store = {
    state,
    watch(getter: (s: typeof state) => unknown, cb: (v: unknown) => void) {
      getter(state)
      const run = () => cb(getter(state))
      watchers.add(run)
      return () => watchers.delete(run)
    },
  }
  Object.assign(root, {
    _vnode: {
      component: {
        props: {},
        subTree: { el: root, children: [null, { el: root, children: [...vnodes, ...rowVnodes] }] },
      },
    },
    __vue_app__: { config: { globalProperties: store ? { $store } : {} } },
  })
  document.body.append(page)
  const input = (i = 0) => els[i].querySelector('input') as HTMLInputElement
  return {
    root,
    toasts,
    state,
    els,
    components,
    groups,
    watchers,
    input,
    options: (i = 0) => components[i].props.options as Options,
    open: (i = 0) => input(i).focus(),
    /** What a pick on the site does: mutate the state, then Vue runs the watchers. */
    change(edit: (p: Persistent) => void) {
      edit(state.persistent)
      for (const run of watchers) run()
    },
  }
}

export interface SiteFilter {
  id: string
  value?: Record<string, unknown>
  disabled?: boolean
}
export interface SiteGroup {
  type: string
  filters: SiteFilter[]
  disabled?: boolean
}

/** The site's search form: the store with its own changes to `stats`, and the root component with `save`. */
export function mountForm(stats: SiteGroup[], known: Record<string, { text: string; option?: unknown }>) {
  const root = document.createElement('div')
  root.setAttribute('data-v-app', '')
  const toasts = root.cloneNode() as HTMLElement
  Object.assign(toasts, { __vue_app__: { config: { globalProperties: {} } } })
  const state = { persistent: { stats } }
  const mutations: Record<string, (p: { group: number; index?: number; value: SiteFilter } & SiteGroup) => void> = {
    setStatFilter({ group, index, value }) {
      if (index === undefined) stats[group].filters.push(value)
      else stats[group].filters.splice(index, 1, value)
    },
    removeStatFilter: ({ group, index }) => void stats[group].filters.splice(index as number, 1),
    pushStatGroup: ({ type, filters }) => void stats.push({ type, filters }),
    removeStatGroup: ({ group }) => void stats.splice(group, 1),
  }
  const commits: string[] = []
  const $store = {
    state,
    watch: () => () => {},
    commit(name: string, payload: never) {
      commits.push(name)
      mutations[name](payload)
    },
  }
  /** What the form had at each save. */
  const saves: SiteGroup[][] = []
  const site = {
    static_: { knownStatsFlat: known },
    save(changed: boolean) {
      if (changed) saves.push(structuredClone(stats))
    },
  }
  const component = { proxy: site, props: {}, subTree: { el: root, children: ['text', null] } }
  Object.assign(root, {
    _vnode: { component: { proxy: {}, props: {}, subTree: { el: root, children: [null, { component }] } } },
    __vue_app__: { config: { globalProperties: { $store } } },
  })
  document.body.append(toasts, root)
  return { root, stats, site, commits, saves }
}
