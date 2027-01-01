import type { Enhancer, EnhancerContext } from '../content/enhancers'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import { createButton, createDecoHost, detailsAnchor, restoreStyle, saveStyle } from './row-ui'

const ATTR = 'data-st-regroup'

const stripSuperior = (s: string) => s.replace(/^Superior /, '')

/** Keyed by the hidden row; opens the group that hides it. */
const reveals = new WeakMap<HTMLElement, () => void>()

export function revealSimilar(row: HTMLElement): void {
  reveals.get(row)?.()
}

/** seller + item (name, base, level, explicit mods) + price: equal keys are the same offer repeated. */
export function groupKey(l: Listing): string {
  const p = l.price ? `${l.price.amount} ${l.price.currency}` : ''
  const mods = l.item.mods
    .filter((m) => m.kind === 'explicit')
    .map((m) => m.text)
    .sort()
    .join('\u0001')
  return [
    l.seller.account,
    stripSuperior(l.item.name),
    stripSuperior(l.item.typeLine),
    l.item.ilvl ?? '',
    mods,
    p,
  ].join('\u0000')
}

/**
 * For the rows a dead copy of the content script left collapsed (see `removeDeadSidebar`). Its button does nothing any
 * more, and the new copy can't group them again: it doesn't have their listings. The site never hides a row with
 * `!important`, so that one is ours.
 */
export function showDeadGroups(doc: Document, resultRow: string): void {
  for (const toggle of doc.querySelectorAll(`[${ATTR}]`)) toggle.remove()
  for (const row of doc.querySelectorAll<HTMLElement>(resultRow)) {
    if (row.style.display !== 'none' || !row.style.getPropertyPriority('display')) continue
    row.style.removeProperty('display')
    if (row.style.length === 0) row.removeAttribute('style')
  }
}

interface Group {
  leader: HTMLElement
  members: HTMLElement[]
  expanded: boolean
  host: HTMLElement | null
  button: HTMLButtonElement | null
  /** What the button shows now, so an unchanged label is never rewritten. */
  label: string
}

/**
 * Consecutive identical offers collapse behind a "+N similar" toggle on the first row. A group is
 * always one unbroken run of equal keys in DOM order: whenever a row changes, the runs around it
 * are rebuilt, so nothing stays hidden under a leader it is no longer adjacent to.
 */
export function createRegroupSimilars(): Enhancer {
  const keys = new WeakMap<HTMLElement, string>()
  const groups = new WeakMap<HTMLElement, Group>() // by leader row
  const memberOf = new WeakMap<HTMLElement, Group>()
  /** cleanup() gets no ctx; the selectors from the last apply serve its neighbour rebuilds. */
  let lastCtx: EnhancerContext | null = null

  /** Rows this enhancer hid. Painting writes a row only when its state changes, so a run of n costs O(n) writes. */
  const hiddenRows = new WeakSet<HTMLElement>()

  const hide = (m: HTMLElement, g: Group) => {
    reveals.set(m, () => {
      g.expanded = true
      paint(g)
    })
    // Still hidden by us (the site did not restyle it meanwhile): nothing to write.
    if (hiddenRows.has(m) && m.style.getPropertyValue('display') === 'none') return
    saveStyle(m)
    m.style.setProperty('display', 'none', 'important')
    hiddenRows.add(m)
  }

  const show = (m: HTMLElement) => {
    hiddenRows.delete(m)
    reveals.delete(m)
    restoreStyle(m)
  }

  const paint = (g: Group) => {
    for (const m of g.members) {
      if (g.expanded) show(m)
      else hide(m, g)
    }
    if (g.button) {
      const label = g.expanded ? t('regroup_hide') : t('regroup_show', { count: g.members.length })
      if (label !== g.label) {
        g.button.textContent = label
        g.button.setAttribute('aria-expanded', String(g.expanded))
        g.label = label
      }
    }
  }

  const ensureToggle = (g: Group, ctx: EnhancerContext) => {
    if (g.host?.isConnected) return
    g.host?.remove()
    const { host, root } = createDecoHost(g.leader, ATTR)
    const button = createButton(g.leader.ownerDocument, '', '')
    button.addEventListener('click', (ev) => {
      ev.stopPropagation()
      g.expanded = !g.expanded
      paint(g)
    })
    root.append(button)
    g.host = host
    g.button = button
    g.label = ''
    detailsAnchor(g.leader, ctx).append(host)
  }

  const isRow = (el: Element | null, ctx: EnhancerContext): el is HTMLElement =>
    !!el && el.matches(ctx.selectors.resultRow)
  const keyedRow = (el: Element | null, ctx: EnhancerContext): el is HTMLElement => isRow(el, ctx) && keys.has(el)

  /** The unbroken run of rows sharing `row`'s key, in DOM order. */
  const runOf = (row: HTMLElement, ctx: EnhancerContext): HTMLElement[] => {
    const key = keys.get(row)
    let start = row
    for (let p = start.previousElementSibling; isRow(p, ctx) && keys.get(p) === key; p = start.previousElementSibling)
      start = p
    const run = [start]
    for (let n = start.nextElementSibling; isRow(n, ctx) && keys.get(n) === key; n = n.nextElementSibling) run.push(n)
    return run
  }

  /** Tears a group down: members shown again, toggle removed. Members outside `keep` are returned as orphans. */
  const drop = (g: Group, keep: ReadonlySet<HTMLElement>, orphans: HTMLElement[]) => {
    for (const m of g.members) {
      memberOf.delete(m)
      show(m)
      if (!keep.has(m)) orphans.push(m)
    }
    g.members = []
    if (groups.get(g.leader) === g) groups.delete(g.leader)
    g.host?.remove()
    g.host = null
    g.button = null
  }

  /** Makes the groups agree with the run around `row`. */
  const regroup = (row: HTMLElement, ctx: EnhancerContext) => {
    const run = runOf(row, ctx)
    const leader = run[0]
    const keep = new Set(run)
    const orphans: HTMLElement[] = []
    let g = groups.get(leader)
    const others = new Set<Group>()
    for (const r of run) {
      const m = memberOf.get(r)
      const l = groups.get(r)
      if (m && m !== g) others.add(m)
      if (l && l !== g) others.add(l)
    }
    for (const o of others) drop(o, keep, orphans)
    if (g) {
      // The group used to reach rows that are no longer adjacent to its leader.
      g.members = g.members.filter((m) => {
        if (keep.has(m)) return true
        memberOf.delete(m)
        show(m)
        orphans.push(m)
        return false
      })
    }
    if (run.length === 1) {
      if (g) drop(g, keep, orphans)
    } else {
      if (!g) {
        g = { leader, members: [], expanded: false, host: null, button: null, label: '' }
        groups.set(leader, g)
      }
      g.members = run.slice(1)
      for (const m of g.members) memberOf.set(m, g)
      ensureToggle(g, ctx)
      paint(g)
    }
    for (const o of orphans) if (keys.has(o)) regroup(o, ctx)
  }

  /** Removes a row's own state without touching its neighbours; returns nothing. */
  const forget = (row: HTMLElement) => {
    const own = groups.get(row)
    if (own) drop(own, new Set(), [])
    const g = memberOf.get(row)
    if (g) {
      memberOf.delete(row)
      g.members = g.members.filter((m) => m !== row)
      show(row)
    }
    keys.delete(row)
  }

  const regroupNeighbours = (row: HTMLElement, ctx: EnhancerContext) => {
    for (const n of [row.previousElementSibling, row.nextElementSibling]) if (keyedRow(n, ctx)) regroup(n, ctx)
  }

  return {
    name: 'regroupSimilars',
    apply(row, listing, ctx) {
      lastCtx = ctx
      forget(row)
      keys.set(row, groupKey(listing))
      regroup(row, ctx)
      // A differently-keyed row may now split a group on either side.
      regroupNeighbours(row, ctx)
    },
    cleanup(row) {
      forget(row)
      const ctx = lastCtx
      if (ctx) regroupNeighbours(row, ctx)
    },
  }
}

export const regroupSimilars = createRegroupSimilars()
