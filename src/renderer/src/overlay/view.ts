export type BuiltinView =
  | 'idle'
  | 'item'
  | 'no-filter'
  | 'no-item'
  | 'setup'
  | 'audit'
  | 'tools'
  | 'dust'
  | 'divcards'
  | 'pricecheck'
  | 'regex'
  | 'extras'
  | 'livehits'

export type View = BuiltinView | `plugin:${string}`

/** The view to open again after an app update, null for none. Not the live hits: they don't outlive the app,
 *  and a view that mounts behind the closed overlay would mark new ones as seen. */
export function restorableView(saved: unknown): View | null {
  return typeof saved !== 'string' || ['', 'idle', 'livehits'].includes(saved) ? null : (saved as View)
}
