import {
  entryAtScope,
  isOverridable,
  type ItemOverrides,
  type OverrideScopeKind,
  type OverrideTarget,
  overrideTarget,
} from '@shared/price-check-overrides'
import { m } from '@shared/paraglide/messages.js'
import type { MouseEvent } from 'react'
import type { ContextMenuEntry } from '../../components/primitives/ContextMenu'
import { followsFracturedChoice, prioritizesFractured } from './opening-state'
import { scopeLabel } from './overrides'
import type { StatFilter } from './types'

/** Right-click on a filter row or chip: its index in `filters` (or the id of a preset chip's choice),
 *  the cursor, and the panel's scale. */
export type FilterContextMenu<T = number> = (target: T, x: number, y: number, scale: number) => void

export function openFilterMenu<T>(e: MouseEvent<HTMLElement>, target: T, open: FilterContextMenu<T>): void {
  e.preventDefault()
  e.stopPropagation()
  // The overlay applies a CSS scale; rect is in scaled viewport pixels and
  // offsetWidth is unscaled, so their ratio recovers the effective scale.
  const el = e.currentTarget
  const scale = el.offsetWidth > 0 ? el.getBoundingClientRect().width / el.offsetWidth : 1
  open(target, e.clientX, e.clientY, scale)
}

export interface OverrideMenuActions {
  set: (scope: OverrideScopeKind, enabled: boolean) => void
  clear: (scope: OverrideScopeKind) => void
  forget: () => void
  prioritizeFractured: (next: boolean) => void
}

/** Class reads before base in the menu, though base wins over class. */
const MENU_ORDER: Record<OverrideScopeKind, number> = { unique: 0, class: 0, base: 1, all: 2 }

/** A heading, then a toggle for each scope. `byDefault` is the state without any override. */
export function scopeEntries(
  target: OverrideTarget,
  { scopes, entries }: ItemOverrides,
  byDefault: boolean,
  actions: Pick<OverrideMenuActions, 'set' | 'clear'>,
): ContextMenuEntry[] {
  if (scopes.length === 0) return []
  const menu: ContextMenuEntry[] = [{ heading: m.price_check_override_heading() }]
  const saved = scopes.map((scope) => entryAtScope(entries, scope, target)?.enabled)
  const lines = scopes.map((scope, i) => ({
    scope,
    // Scopes run narrow to wide, so an unset one takes the next that is set.
    value: saved.slice(i).find((v) => v !== undefined) ?? byDefault,
    isDefault: saved[i] === undefined,
  }))
  for (const { scope, value, isDefault } of lines.sort((a, b) => MENU_ORDER[a.scope.kind] - MENU_ORDER[b.scope.kind])) {
    menu.push({
      label: m.price_check_override_for({ scope: scopeLabel(scope) }),
      value,
      isDefault,
      onChange: (next) => actions.set(scope.kind, next),
      onReset: () => actions.clear(scope.kind),
    })
  }
  return menu
}

/** The menu for a filter. `hasFracturedMod` says whether the item has one, for the Fractured chip. */
export function overrideMenuEntries(
  f: StatFilter,
  overrides: ItemOverrides,
  hasFracturedMod: boolean,
  byDefault: boolean,
  actions: OverrideMenuActions,
): ContextMenuEntry[] {
  if (!isOverridable(f)) return []
  const menu = scopeEntries(overrideTarget(f), overrides, byDefault, actions)
  if (menu.length === 0) return []
  const more: ContextMenuEntry[] = []
  if (hasFracturedMod && followsFracturedChoice(f)) {
    const on = prioritizesFractured(overrides)
    more.push({
      label: on ? m.price_check_fractured_deprioritize() : m.price_check_fractured_prioritize(),
      onClick: () => actions.prioritizeFractured(!on),
    })
  }
  if (f.learned) more.push({ label: m.price_check_learned_forget(), onClick: actions.forget })
  return more.length > 0 ? [...menu, { divider: true }, ...more] : menu
}
