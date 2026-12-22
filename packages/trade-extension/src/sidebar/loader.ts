import { type MountSidebar, SIDEBAR_GLOBAL } from './contract'

// React-free: the content script and the background both import this (R23).

/** The sidebar bundle file, as WXT emits the `sidebar` unlisted script. */
export const SIDEBAR_FILE = 'sidebar.js'

export interface LoadSidebarMessage {
  type: 'loadSidebar'
}

export type LoadSidebarReply = { ok: true } | { ok: false; error: string }

export const isLoadSidebar = (m: unknown): m is LoadSidebarMessage =>
  typeof m === 'object' && m !== null && (m as { type?: unknown }).type === 'loadSidebar'

export interface ExecuteScript {
  executeScript(injection: { target: { tabId: number; frameIds?: number[] }; files: string[] }): Promise<unknown>
}

export interface MessageSenderLike {
  tab?: { id?: number }
  frameId?: number
}

/**
 * Background side: inject the sidebar bundle into the frame that asked. `executeScript`
 * runs files in the extension's isolated world, the same one as the content script, so
 * the bundle's global is visible to it.
 */
export async function injectSidebar(scripting: ExecuteScript, sender: MessageSenderLike): Promise<LoadSidebarReply> {
  const tabId = sender.tab?.id
  if (tabId === undefined) return { ok: false, error: 'not sent from a tab' }
  // Never guess the top frame: inject only into the frame that asked.
  const frameId = sender.frameId
  if (typeof frameId !== 'number') return { ok: false, error: 'not sent from a frame' }
  try {
    await scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: [SIDEBAR_FILE] })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Content side: ask the background to inject the bundle (once), then read its mount function. */
export async function requestSidebar(
  send: (m: LoadSidebarMessage) => Promise<unknown>,
  scope: Record<string, unknown> = globalThis as unknown as Record<string, unknown>,
): Promise<MountSidebar> {
  const ready = scope[SIDEBAR_GLOBAL]
  if (typeof ready === 'function') return ready as MountSidebar
  const reply = (await send({ type: 'loadSidebar' })) as LoadSidebarReply | undefined
  if (!reply?.ok) throw new Error(reply && !reply.ok ? reply.error : 'no reply from the background')
  const fn = scope[SIDEBAR_GLOBAL]
  if (typeof fn !== 'function') throw new Error('sidebar bundle did not register')
  return fn as MountSidebar
}
