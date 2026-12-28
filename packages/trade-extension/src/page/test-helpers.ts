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

/** A production Vue app as the page script sees it: a root with `_vnode`, the store, and one component per box. */
export function mountSite(persistent: Persistent = {}, { boxes = 1, store = true } = {}) {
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
        subTree: { el: root, children: [null, { el: root, children: vnodes }] },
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
