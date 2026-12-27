import {
  type Handoff,
  LINK_PING_MS,
  LINK_PORTS,
  LINK_VERSION,
  LIVE_LIMITS,
  type LiveBatch,
  parseLiveBatch,
  parseToExtension,
  type ToApp,
  type ToExtension,
} from '@shared/trade-link/protocol'
import type { KeyValueStore } from '../storage/kv'
import { searchAt, type WakeMessage } from './page'

export interface SocketLike {
  send(s: string): void
  close(): void
  onmessage: ((e: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}
export interface PagePort {
  postMessage(m: unknown): void
  onMessage(cb: (m: unknown) => void): void
  onDisconnect(cb: () => void): void
  disconnect(): void
}
export interface LinkClientDeps {
  openSocket(url: string): SocketLike
  clientId(): Promise<string>
  version: string
  openUrl(url: string): Promise<boolean>
  ports?: readonly number[]
  /** Whether the user lets us link (Firefox asks first). Nothing connects until it says so. Absent = yes. */
  allowed?(): Promise<boolean>
  /** Called with every ping, for a browser that doesn't count an open socket as activity. */
  keepAlive?(): void
  /** How long a port gets to say `welcome` (default 1.5 s). */
  welcomeMs?: number
}
export interface TradeLinkClient {
  addPage(port: PagePort): void
  /** Connects if needed and answers once it knows (at most 2 s). */
  checkConnected(): Promise<boolean>
  /** Whether the link is up, once any running attempt is done. Never starts one. */
  isConnected(): Promise<boolean>
  /** Drops the link, for when the user takes their OK back. */
  close(): void
}

/** How long a port gets to say `welcome`, unless `welcomeMs` says otherwise. */
const WELCOME_MS = 1_500
/** Shortest time between two attempts that a page asks for. */
const RETRY_MS = 5_000
/** How long the link outlives the last page: a refresh looks the same as closing the tab. */
const LINGER_MS = 5_000
const CHECK_MS = 2_000
/** Handoffs kept for pages that haven't loaded yet: the newest few, each as long as Scalpel keeps one. */
const HANDOFF_MAX = 5
const HANDOFF_MS = 2 * 60_000
/** How long live results of one search are collected into one message. */
const LIVE_MS = 250

/** A socket whose server said `welcome` and got our `hello`. */
interface Link {
  socket: SocketLike
  ping: ReturnType<typeof setInterval>
}

const isType = (m: unknown, type: string): boolean =>
  typeof m === 'object' && m !== null && (m as { type?: unknown }).type === type

/** Where a page is, from its wake; null when the wake doesn't say. */
function readWake(m: unknown): Omit<WakeMessage, 'type'> | null {
  const { url, firstUrl, served } = m as Partial<Record<keyof WakeMessage, unknown>>
  return typeof url === 'string' && typeof firstUrl === 'string' ? { url, firstUrl, served: served === true } : null
}

const sameSearch = (h: Handoff, s: { game: string; slug: string }) => h.game === s.game && h.slug === s.slug

const read = (e: { data: unknown }): ToExtension | null =>
  typeof e.data === 'string' ? parseToExtension(e.data) : null

const encode = (m: ToApp): string => JSON.stringify(m)

/** Lets go of a socket: nothing it does later reaches us. */
function discard(socket: SocketLike): void {
  socket.onmessage = null
  socket.onclose = null
  socket.onerror = null
  try {
    socket.close()
  } catch {}
}

/** Background side: holds one socket to Scalpel while a trade page is open. */
export function createLinkClient(deps: LinkClientDeps): TradeLinkClient {
  const ports = deps.ports ?? LINK_PORTS
  const pages = new Set<PagePort>()
  /** `checkConnected` calls still waiting. */
  let checks = 0
  let lingerTimer: ReturnType<typeof setTimeout> | null = null
  let link: Link | null = null
  let attempt: Promise<boolean> | null = null
  let lastAttemptAt: number | null = null
  /** Where each page is, from its last wake, and whether it already had a handoff (one per page). */
  const pageAt = new Map<PagePort, { firstUrl: string; served: boolean }>()
  /** Handoffs no page has taken yet, newest first. */
  let handoffs: Array<{ handoff: Handoff; at: number }> = []
  /** Live results not sent yet, by search. The timer is null once their time is up and they only wait for a link. */
  const live = new Map<string, { batch: LiveBatch; timer: ReturnType<typeof setTimeout> | null }>()

  const allowed = async () => !deps.allowed || (await deps.allowed().catch(() => false))
  const wanted = () => pages.size > 0 || checks > 0 || lingerTimer !== null

  function stopLinger(): void {
    if (lingerTimer !== null) clearTimeout(lingerTimer)
    lingerTimer = null
  }

  function drop(l: Link): void {
    if (link !== l) return
    link = null
    clearInterval(l.ping)
    stopLinger()
    clearLive()
    discard(l.socket)
  }

  function dropIfUnwanted(): void {
    if (!link || wanted()) return
    drop(link)
    // We closed a working link on purpose, so the next page may connect at once.
    lastAttemptAt = null
  }

  function send(l: Link, frame: string): boolean {
    if (link !== l) return false
    try {
      l.socket.send(frame)
      return true
    } catch {
      drop(l)
      return false
    }
  }

  async function open(l: Link, id: number, url: string): Promise<void> {
    let ok = false
    try {
      ok = await deps.openUrl(url)
    } catch {}
    send(l, encode({ type: 'opened', id, ok }))
  }

  /**
   * Gives the page the handoff for its search, once: a dismissed card must not come back on the next focus.
   * Only a page that loaded at that search and has had none yet: Scalpel opens a new tab for every handoff,
   * so another tab that already shows the search, or already had a card, isn't the one it opened. The page
   * says whether it had one, since this map forgets it with the port.
   */
  function deliver(port: PagePort): boolean {
    const where = pageAt.get(port)
    const search = where && !where.served ? searchAt(where.firstUrl) : null
    if (!where || !search) return false
    const now = Date.now()
    handoffs = handoffs.filter((k) => now - k.at <= HANDOFF_MS)
    const kept = handoffs.find((k) => sameSearch(k.handoff, search))
    if (!kept) return false
    try {
      port.postMessage({ type: 'handoff', handoff: kept.handoff })
    } catch {
      return false
    }
    handoffs = handoffs.filter((k) => k !== kept)
    where.served = true
    return true
  }

  function keep(h: Handoff): void {
    handoffs = [{ handoff: h, at: Date.now() }, ...handoffs.filter((k) => !sameSearch(k.handoff, h))].slice(
      0,
      HANDOFF_MAX,
    )
    // Newest page first: the tab Scalpel just opened, not an older one on the same search.
    for (const port of [...pages].reverse()) if (deliver(port)) return
  }

  function clearLive(): void {
    for (const { timer } of live.values()) if (timer !== null) clearTimeout(timer)
    live.clear()
  }

  function sendLive(key: string): void {
    const waiting = live.get(key)
    if (!waiting) return
    waiting.timer = null
    // A connection attempt is running: `adopt` sends it, or the attempt fails and drops it.
    if (!link) return
    live.delete(key)
    const { listings, more, ...search } = waiting.batch
    const over = Math.max(0, listings.length - LIVE_LIMITS.listings)
    send(
      link,
      encode({ type: 'live', ...search, listings: listings.slice(0, LIVE_LIMITS.listings), more: more + over }),
    )
  }

  /** Adds a page's live results to their search's batch, newest first. Without a link on the way they're dropped. */
  function collectLive(batch: LiveBatch): void {
    if (!link && !attempt) return
    const key = `${batch.game}/${batch.slug}`
    const waiting = live.get(key)
    if (!waiting) {
      live.set(key, { batch, timer: setTimeout(() => sendLive(key), LIVE_MS) })
      return
    }
    // Two tabs on one search find the same listings.
    const ids = new Set(batch.listings.map((l) => l.id))
    const older = waiting.batch.listings.filter((l) => !ids.has(l.id))
    // Clipped only when sent, so a listing that didn't fit isn't counted twice.
    waiting.batch = { ...batch, listings: [...batch.listings, ...older], more: batch.more + waiting.batch.more }
  }

  function adopt(socket: SocketLike): void {
    const l: Link = {
      socket,
      ping: setInterval(() => {
        deps.keepAlive?.()
        send(l, encode({ type: 'ping' }))
      }, LINK_PING_MS),
    }
    link = l
    socket.onclose = () => drop(l)
    socket.onerror = () => drop(l)
    socket.onmessage = (e) => {
      const m = link === l ? read(e) : null
      if (m?.type === 'open') void open(l, m.id, m.url)
      else if (m?.type === 'handoff') keep(m.handoff)
    }
    for (const [key, { timer }] of [...live]) if (timer === null) sendLive(key)
  }

  /** True once this port is our link. Whatever answers there gets nothing from us before a valid `welcome`. */
  function tryPort(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      let socket: SocketLike
      try {
        socket = deps.openSocket(`ws://127.0.0.1:${port}`)
      } catch {
        resolve(false)
        return
      }
      let settled = false
      let welcomed = false
      const fail = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        discard(socket)
        resolve(false)
      }
      let timer = setTimeout(fail, deps.welcomeMs ?? WELCOME_MS)

      const sayHello = async () => {
        try {
          const clientId = await deps.clientId()
          // Again, as the answer may have changed while Scalpel asked its own question.
          const ok = await allowed()
          if (settled) return
          if (!ok || !wanted()) {
            fail()
            return
          }
          socket.send(encode({ type: 'hello', v: LINK_VERSION, clientId, version: deps.version }))
        } catch {
          fail()
          return
        }
        settled = true
        clearTimeout(timer)
        adopt(socket)
        resolve(true)
      }

      socket.onclose = fail
      socket.onerror = fail
      socket.onmessage = (e) => {
        if (settled || welcomed || read(e)?.type !== 'welcome') return
        welcomed = true
        // A fresh limit, so an id that never loads can't hold the attempt open.
        clearTimeout(timer)
        timer = setTimeout(fail, WELCOME_MS)
        void sayHello()
      }
    })
  }

  async function tryPorts(): Promise<boolean> {
    if (deps.allowed && !(await allowed())) return false
    for (const port of ports) {
      if (!wanted()) return false
      if (await tryPort(port)) return link !== null
    }
    return false
  }

  /** Joins the running attempt, if there is one. */
  function connect(): Promise<boolean> {
    if (link) return Promise.resolve(true)
    if (!attempt) {
      lastAttemptAt = Date.now()
      attempt = tryPorts().finally(() => {
        attempt = null
        if (!link) {
          stopLinger()
          clearLive()
        }
        dropIfUnwanted()
      })
    }
    return attempt
  }

  function wake(): void {
    if (link || attempt) return
    const since = lastAttemptAt === null ? RETRY_MS : Date.now() - lastAttemptAt
    // Negative when the clock was set back; that must not block us.
    if (since >= 0 && since < RETRY_MS) return
    void connect()
  }

  return {
    addPage(port) {
      pages.add(port)
      stopLinger()
      port.onMessage((m) => {
        if (!pages.has(port)) return
        if (isType(m, 'live')) {
          const batch = parseLiveBatch(m)
          if (!batch || batch.listings.length === 0) return
          // The page may be in the background for hours: nothing else would bring a lost link back.
          wake()
          collectLive(batch)
          return
        }
        if (!isType(m, 'wake')) return
        const where = readWake(m)
        if (where)
          pageAt.set(port, { firstUrl: where.firstUrl, served: where.served || (pageAt.get(port)?.served ?? false) })
        wake()
        deliver(port)
      })
      port.onDisconnect(() => {
        pageAt.delete(port)
        if (!pages.delete(port) || pages.size > 0 || !(link || attempt)) return
        stopLinger()
        lingerTimer = setTimeout(() => {
          lingerTimer = null
          dropIfUnwanted()
        }, LINGER_MS)
      })
      wake()
    },

    async checkConnected() {
      checks++
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const tooLate = new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), CHECK_MS)
        })
        return await Promise.race([connect(), tooLate])
      } finally {
        clearTimeout(timer)
        checks--
        dropIfUnwanted()
      }
    },

    async isConnected() {
      await attempt
      return link !== null
    },

    close() {
      if (link) drop(link)
    },
  }
}

const CLIENT_ID_KEY = 'linkClientId'

/** This browser's id for Scalpel: made once, then kept. Calls share one read, so two first calls can't make two ids. */
export function createClientIdReader(kv: KeyValueStore): () => Promise<string> {
  let loading: Promise<string> | null = null
  const load = async () => {
    const saved = await kv.get<unknown>(CLIENT_ID_KEY)
    if (typeof saved === 'string' && saved !== '') return saved
    const id = crypto.randomUUID()
    await kv.set(CLIENT_ID_KEY, id)
    return id
  }
  return () => {
    loading ??= load().catch((e) => {
      loading = null
      throw e
    })
    return loading
  }
}
