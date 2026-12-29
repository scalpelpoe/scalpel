import type { FilterFile } from '@shared/types'
import { ipcMain, type WebContents } from 'electron'
import type { AppEvent } from '../../plugin-sdk/src/types'

/** How many `ctx.onAppEvent` handlers each window has. Several plugins share the main overlay's window. */
const watchers = new Map<WebContents, number>()

/** Tell every plugin that listens what just happened in Scalpel. */
export function emitAppEvent(event: AppEvent): void {
  for (const [wc, count] of watchers) {
    if (count > 0 && !wc.isDestroyed()) wc.send('plugins:app-event', event)
  }
}

/** Register the capability backing `ctx.onAppEvent`. */
export function registerPluginAppEventHandlers(): void {
  ipcMain.on('plugins:app-events-watch', ({ sender }) => {
    const count = watchers.get(sender)
    if (count === undefined) sender.once('destroyed', () => watchers.delete(sender))
    watchers.set(sender, (count ?? 0) + 1)
  })
  ipcMain.on('plugins:app-events-unwatch', ({ sender }) => {
    const count = watchers.get(sender)
    // Stays in the map at zero until the window is gone, so 'destroyed' is hooked once.
    if (count) watchers.set(sender, count - 1)
  })
}

const VISIBLE = { Show: 2, Minimal: 1, Hide: 0 }

/**
 * Whether a move between two blocks makes an item matter more or less. Being
 * shown decides first: a hidden t4 is lower than a shown t5. After that only
 * FilterBlade's numbered tiers of one list have an order. File order is no
 * help, because exceptions and rest tiers sit anywhere.
 */
export function moveDirection(filter: FilterFile, fromIndex: number, toIndex: number): 'up' | 'down' | undefined {
  const from = filter.blocks[fromIndex]
  const to = filter.blocks[toIndex]
  if (!from || !to) return undefined
  const shown = VISIBLE[to.visibility] - VISIBLE[from.visibility]
  if (shown !== 0) return shown > 0 ? 'up' : 'down'
  if (!from.tierTag || from.tierTag.typePath !== to.tierTag?.typePath) return undefined
  const rank = (tier: string): number => Number(/^t(\d+)/.exec(tier)?.[1])
  const ranks = rank(from.tierTag.tier) - rank(to.tierTag.tier)
  // NaN when either tier has no number.
  return ranks > 0 ? 'up' : ranks < 0 ? 'down' : undefined
}

export function emitTierChanged(baseTypes: string[], direction: 'up' | 'down' | undefined): void {
  emitAppEvent({ type: 'tier-changed', baseTypes, ...(direction && { direction }) })
}
