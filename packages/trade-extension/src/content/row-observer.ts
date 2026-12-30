import type { ListingStore } from '../listings/store'
import type { SiteSelectors } from '../site/selectors'
import { type Enhancer, type EnhancerContext, runApply, runCleanup } from './enhancers'
import { featureHealth } from './health'

const MARK = 'data-st-listing'
/** Our own decoration hosts carry this attribute; the observer never treats them as rows. */
export const HOST_ATTR = 'data-st-host'
export const PREPARE_TIMEOUT_MS = 3000

export interface RowObserver {
  stop(): void
  /** Makes every processed row anew with the current ctx, in the next frame. Until then the rows keep what they have. */
  refresh(): void
  /** Re-runs the prepare of every enhancer (or only the named ones), then refresh(). */
  rePrepare(names?: readonly string[]): Promise<void>
}

interface Work {
  row: HTMLElement
  id: string
  prev: string | null
  listing: ReturnType<ListingStore['get']>
}

const inOwnHost = (el: Element) => el.hasAttribute(HOST_ATTR) || el.closest(`[${HOST_ATTR}]`) !== null

/** Per-row decoration is plain DOM only; React never runs here. `sel` is only the mount-time fallback: live selectors come from ctx(). */
export function createRowObserver(
  container: Element,
  _sel: SiteSelectors,
  store: ListingStore,
  enhancers: Enhancer[],
  ctx: () => EnhancerContext,
): RowObserver {
  const queue = new Set<HTMLElement>()
  /** Rows whose listing has not reached the store yet. */
  const pending = new Set<HTMLElement>()
  /** Decorated rows to make anew. They keep what they have until then: an empty row in between is a visible blink. */
  const stale = new Set<HTMLElement>()
  const ready = new Map<Enhancer, boolean>()
  const tokens = new Map<Enhancer, number>()
  let raf = 0
  let stopped = false
  /** True when a row was applied while some enhancer was still preparing. */
  let skipped = false
  const live = () => ctx().selectors

  const schedule = () => {
    if (stopped || raf || queue.size === 0) return
    raf = requestAnimationFrame(flush)
  }

  const prune = () => {
    for (const r of pending) if (!r.isConnected) pending.delete(r)
  }

  const flush = () => {
    raf = 0
    if (stopped) return
    syncObserve()
    const c = ctx()
    const sel = c.selectors
    const usable = enhancers.filter((e) => ready.get(e) !== false)
    if (usable.length < enhancers.length) skipped = true
    prune()
    // All of them before the first is made anew, as some features look at several rows.
    for (const row of stale) {
      runCleanup(enhancers, row)
      row.removeAttribute(MARK)
    }
    stale.clear()
    // Reads first.
    const todo: Work[] = []
    for (const row of queue) {
      if (!row.isConnected) {
        pending.delete(row)
        continue
      }
      const id = row.getAttribute(sel.rowIdAttr)
      if (!id) continue
      const prev = row.getAttribute(MARK)
      if (prev === id) {
        pending.delete(row)
        continue
      }
      todo.push({ row, id, prev, listing: store.get(id) })
    }
    queue.clear()
    // Then writes.
    for (const { row, id, prev, listing } of todo) {
      if (prev !== null) {
        runCleanup(enhancers, row)
        row.removeAttribute(MARK)
      }
      if (!listing) {
        pending.add(row)
        continue
      }
      pending.delete(row)
      if (import.meta.env.DEV) performance.mark('st-row-start')
      runApply(usable, row, listing, c)
      row.setAttribute(MARK, id)
      if (import.meta.env.DEV) {
        try {
          performance.measure('st-row', 'st-row-start')
        } catch {
          // dev-only instrumentation
        }
        performance.clearMarks('st-row-start')
        performance.clearMeasures('st-row')
      }
    }
  }

  const enqueueTree = (node: Node) => {
    if (node.nodeType !== 1) return
    const el = node as HTMLElement
    if (inOwnHost(el)) return
    const rowSel = live().resultRow
    if (el.matches(rowSel)) queue.add(el)
    for (const r of el.querySelectorAll<HTMLElement>(rowSel)) if (!inOwnHost(r)) queue.add(r)
  }

  const mo = new MutationObserver((records) => {
    syncObserve()
    const sel = live()
    for (const rec of records) {
      if (rec.type === 'childList') for (const n of rec.addedNodes) enqueueTree(n)
      else if (
        rec.attributeName === sel.rowIdAttr &&
        rec.target.nodeType === 1 &&
        (rec.target as Element).matches(sel.resultRow) &&
        !inOwnHost(rec.target as Element)
      )
        queue.add(rec.target as HTMLElement)
    }
    schedule()
  })
  let observedAttr = ''
  /** Observe only the row id attribute; re-observe when a swapped selector table renames it. */
  const syncObserve = () => {
    const attr = live().rowIdAttr
    if (attr === observedAttr) return
    observedAttr = attr
    mo.disconnect()
    mo.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: [attr] })
  }
  syncObserve()

  const offPut = store.onPut((ids) => {
    prune()
    const set = new Set(ids)
    const attr = live().rowIdAttr
    for (const row of pending) {
      const id = row.getAttribute(attr)
      if (id && set.has(id)) queue.add(row)
    }
    schedule()
  })

  const refresh = () => {
    if (stopped) return
    syncObserve()
    skipped = false
    for (const row of container.querySelectorAll<HTMLElement>(`[${MARK}]`)) {
      stale.add(row)
      queue.add(row)
    }
    schedule()
  }

  /**
   * One enhancer's prepare, bounded by a timeout so a hung one cannot hold rows back. Rows apply
   * once it settles or times out. A prepare that succeeds after its timeout (slow network) still
   * counts while its token is current: its health clears and every row re-applies with its data.
   */
  const prepareOne = (e: Enhancer): Promise<void> => {
    if (!e.prepare) {
      ready.set(e, true)
      return Promise.resolve()
    }
    const token = (tokens.get(e) ?? 0) + 1
    tokens.set(e, token)
    ready.set(e, false)
    const current = () => token === tokens.get(e) && !stopped
    return new Promise<void>((resolve) => {
      let done = false
      let timedOut = false
      const settle = (err?: unknown, failed = false) => {
        if (done) return
        done = true
        clearTimeout(timer)
        // A superseded prepare says nothing about the feature's health now: only the current one may
        // raise or clear its banner.
        if (current()) {
          if (failed) featureHealth.getState().report(e.name, err)
          else featureHealth.getState().clear(e.name)
          ready.set(e, true)
          if (skipped) refresh()
          else schedule()
        }
        resolve()
      }
      const lateSuccess = () => {
        if (!timedOut || !current()) return
        featureHealth.getState().clear(e.name)
        refresh()
      }
      const timer = setTimeout(() => {
        timedOut = true
        settle(new Error('prepare timed out'), true)
      }, PREPARE_TIMEOUT_MS)
      try {
        Promise.resolve(e.prepare?.(ctx())).then(
          () => (done ? lateSuccess() : settle()),
          (err) => settle(err, true),
        )
      } catch (err) {
        settle(err, true)
      }
    })
  }

  const prepareSome = (names?: readonly string[]) =>
    Promise.all(enhancers.filter((e) => !names || names.includes(e.name)).map(prepareOne)).then(() => undefined)

  const startSel = live()
  for (const r of container.querySelectorAll<HTMLElement>(startSel.resultRow)) if (!inOwnHost(r)) queue.add(r)
  void prepareSome()
  schedule()

  return {
    stop() {
      stopped = true
      mo.disconnect()
      offPut()
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      queue.clear()
      pending.clear()
      stale.clear()
    },
    refresh,
    async rePrepare(names) {
      await prepareSome(names)
      refresh()
    },
  }
}

export function observeRows(
  container: Element,
  sel: SiteSelectors,
  store: ListingStore,
  enhancers: Enhancer[],
  ctx: () => EnhancerContext,
): () => void {
  const ro = createRowObserver(container, sel, store, enhancers, ctx)
  return () => ro.stop()
}
