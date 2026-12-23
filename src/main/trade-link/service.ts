import { type Handoff, type LiveBatch } from '@shared/trade-link/protocol'
import type { LinkClient, LinkServer, LinkServerDeps } from './server'

export interface TradeLinkServiceDeps {
  /** The handler fills in appVersion and allowOrigin. */
  createServer(deps: Pick<LinkServerDeps, 'onConnect' | 'onMessage' | 'onDisconnect'>): LinkServer
  /** The user turned the link off. */
  onOff(): void
  now?: () => number
  /** The default browser, for when the linked one can't open the search. */
  openExternal(url: string): Promise<void>
  /** Lets the browser bring its window to the front when it opens the search. */
  allowForeground(): void
  /** New live-search results from a linked browser. */
  onLive?(b: LiveBatch): void
  /** A browser linked, so live-search results may follow. */
  onLinked?(): void
}

export interface TradeLinkService {
  setEnabled(on: boolean): Promise<void>
  /** Waits for pending toggles. Nothing listens afterwards, even if setEnabled(true) follows. */
  stop(): Promise<void>
  /** Tells every linked browser what was just price checked. Already parsed and checked by the caller. */
  handoff(h: Handoff): void
  /** Opens a search URL built in main, in any linked browser. False when nothing could open it. */
  openSearch(url: string): Promise<boolean>
  /** Drops the browser with this origin. It can come back if its origin is still allowed. */
  disconnect(origin: string): void
}

/** How long the linked browser gets to say it opened the search before the default browser does. */
const OPEN_TIMEOUT_MS = 1_500
/** How long a handoff waits for a browser that isn't linked yet: the search tab it opens links once it loads. */
const HANDOFF_KEEP_MS = 120_000

export function createTradeLinkService(deps: TradeLinkServiceDeps): TradeLinkService {
  const now = deps.now ?? Date.now

  let enabled = false
  let closed = false
  let server: LinkServer | null = null
  const clients = new Set<LinkClient>()
  /** Toggles run one after another through this chain. */
  let queue: Promise<void> = Promise.resolve()
  let nextOpenId = 0
  /** Opens waiting on the browser's answer, by message id. */
  const pendingOpens = new Map<number, { client: LinkClient; settle(ok: boolean): void }>()
  /** The newest handoff, and the browsers that already have it, so a reconnect can't bring back a dismissed card. */
  let kept: { handoff: Handoff; at: number; sentTo: Set<string> } | null = null

  /** Resolves true once the browser opened the search, false on a refusal, a timeout or a disconnect. */
  function askBrowser(c: LinkClient, url: string): Promise<boolean> {
    const id = ++nextOpenId
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => settle(false), OPEN_TIMEOUT_MS)
      function settle(ok: boolean): void {
        // Each open resolves once: the first of answer, timeout or disconnect wins.
        if (!pendingOpens.delete(id)) return
        clearTimeout(timer)
        resolve(ok)
      }
      pendingOpens.set(id, { client: c, settle })
      try {
        c.send({ type: 'open', id, url })
      } catch {
        settle(false)
      }
    })
  }

  function onOpened(c: LinkClient, id: number, ok: boolean): void {
    const p = pendingOpens.get(id)
    // Late, unknown or from another browser: nothing waits on it.
    if (p?.client === c) p.settle(ok)
  }

  function settleOpens(c: LinkClient | null): void {
    for (const p of [...pendingOpens.values()]) if (c === null || p.client === c) p.settle(false)
  }

  async function openSearch(url: string): Promise<boolean> {
    if (!enabled) return false
    // A linked browser first, then the default browser.
    const [c] = clients
    if (c) {
      deps.allowForeground()
      if (await askBrowser(c, url)) return true
    }
    try {
      await deps.openExternal(url)
      return true
    } catch (err) {
      console.error('[trade-link] could not open a search', err)
      return false
    }
  }

  function sendHandoff(c: LinkClient, h: Handoff): void {
    try {
      c.send({ type: 'handoff', handoff: h })
    } catch {
      // That browser is going away; the others still get it.
    }
  }

  function handoff(h: Handoff): void {
    if (!enabled) return
    kept = { handoff: h, at: now(), sentTo: new Set() }
    for (const c of clients) {
      kept.sentTo.add(c.clientId)
      sendHandoff(c, h)
    }
  }

  function onHello(c: LinkClient): void {
    if (kept && now() - kept.at > HANDOFF_KEEP_MS) kept = null
    if (!kept || kept.sentTo.has(c.clientId)) return
    kept.sentTo.add(c.clientId)
    sendHandoff(c, kept.handoff)
  }

  async function turnOn(): Promise<void> {
    if (enabled || closed) return
    const s = deps.createServer({
      onConnect(c) {
        if (!enabled || server !== s) return
        clients.add(c)
        onHello(c)
        deps.onLinked?.()
      },
      onMessage(c, m) {
        if (!enabled || server !== s) return
        if (m.type === 'opened') onOpened(c, m.id, m.ok)
        else if (m.type === 'live') deps.onLive?.(m)
      },
      onDisconnect(c) {
        if (!enabled || server !== s) return
        clients.delete(c)
        // Nothing will answer now: the default browser opens it straight away.
        settleOpens(c)
      },
    })
    server = s
    enabled = true
    await s.start()
  }

  async function turnOff(announce: boolean): Promise<void> {
    if (!enabled) return
    const s = server
    enabled = false
    server = null
    kept = null
    clients.clear()
    settleOpens(null)
    if (announce) deps.onOff()
    await s?.stop()
  }

  function enqueue(job: () => Promise<void>): Promise<void> {
    const run = queue.then(job)
    // One failed toggle must not jam the chain.
    queue = run.catch((err) => console.error('[trade-link] toggle failed', err))
    return queue
  }

  return {
    setEnabled(on) {
      return enqueue(() => (on ? turnOn() : turnOff(true)))
    },

    stop() {
      closed = true
      return enqueue(() => turnOff(false))
    },

    handoff,
    openSearch,
    disconnect: (origin) => server?.disconnect(origin),
  }
}
