/**
 * Just enough of Vue 3's insides to reach a production app's store and a component from outside it.
 * None of this is public API: an unknown shape gives null, and nothing here throws.
 */

export interface Component {
  props: Record<string, unknown>
}

export interface Store {
  state: unknown
  /** Returns the unwatch function. */
  watch(getter: (state: unknown) => unknown, cb: () => void): () => void
}

/** `value[key]`, or undefined when `value` is not an object. */
export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined

/** The Vuex store of the app mounted at `root`. */
export function findStore(root: Element | null): Store | null {
  try {
    const app = field(root, '__vue_app__')
    const store = field(field(field(app, 'config'), 'globalProperties'), '$store')
    return typeof field(store, 'watch') === 'function' && field(store, 'state') ? (store as Store) : null
  } catch {
    return null
  }
}

/**
 * The first component drawn as `el` that `accept` takes. Vue leaves no handle on the element of a
 * production build, so this walks the tree from the root's vnode. A wrapper shares its child's
 * element, hence `accept`.
 */
export function findComponent(
  root: Element | null,
  el: Element,
  accept: (component: Component) => boolean = () => true,
): Component | null {
  try {
    const stack = [field(root, '_vnode')]
    while (stack.length) {
      const vnode = stack.pop()
      const component = field(vnode, 'component')
      if (component) {
        const subTree = field(component, 'subTree')
        const props = field(component, 'props')
        if (field(subTree, 'el') === el && typeof props === 'object' && props && accept(component as Component))
          return component as Component
        stack.push(subTree)
      } else {
        const children = field(vnode, 'children')
        if (Array.isArray(children)) for (const child of children) stack.push(child)
      }
    }
    return null
  } catch {
    return null
  }
}
