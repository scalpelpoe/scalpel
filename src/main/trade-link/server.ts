import http from 'node:http'
import type { Duplex } from 'node:stream'
import { type RawData, WebSocket, WebSocketServer } from 'ws'
import {
  LINK_MAX_BYTES,
  LINK_PORTS,
  LINK_VERSION,
  parseToApp,
  type ToApp,
  type ToExtension,
} from '@shared/trade-link/protocol'

export interface LinkClient {
  clientId: string
  origin: string
  send(m: ToExtension): void
}

export interface LinkServerDeps {
  appVersion: string
  allowOrigin(origin: string | undefined): boolean | Promise<boolean>
  onConnect(c: LinkClient): void
  onMessage(c: LinkClient, m: Exclude<ToApp, { type: 'hello' | 'ping' }>): void
  onDisconnect(c: LinkClient): void
  ports?: readonly number[]
  /** Silence longer than this drops the client (default 60_000). */
  idleMs?: number
}

/** `start` resolves with the port in use, or null when none could be opened. It never rejects. */
export interface LinkServer {
  start(): Promise<number | null>
  stop(): Promise<void>
  clients(): LinkClient[]
  /** Drops every connection from this origin. */
  disconnect(origin: string): void
}

const HELLO_MS = 5_000
const RETRY_MS = 30_000
/** A client that doesn't read its replies is cut off past this much unsent data. */
const MAX_BUFFERED = 4 * 1024 * 1024
const REFUSED = 'HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'

/** An unhandled 'error' event on any socket would take down the main process. */
const swallow = () => {}

/** Handlers belong to other modules: a throw there must never reach main. */
function safe(fn: () => void): void {
  try {
    fn()
  } catch (err) {
    console.error('[trade-link] handler threw', err)
  }
}

interface Conn {
  ws: WebSocket
  origin: string
  client: LinkClient | null
  gone: boolean
}

export function createLinkServer(deps: LinkServerDeps): LinkServer {
  const ports = deps.ports ?? LINK_PORTS
  const idleMs = deps.idleMs ?? 60_000

  /** Bumped by stop(); work started under an older value must undo itself. */
  let generation = 0
  let startPromise: Promise<number | null> | null = null
  let retryTimer: NodeJS.Timeout | null = null
  let server: http.Server | null = null
  const conns = new Set<Conn>()
  const byId = new Map<string, Conn>()
  /** Upgrades waiting on allowOrigin, so stop() can cut them. */
  const pending = new Set<Duplex>()

  const wss = new WebSocketServer({ noServer: true, maxPayload: LINK_MAX_BYTES })
  wss.on('error', swallow)

  function release(conn: Conn): void {
    if (conn.gone) return
    conn.gone = true
    conns.delete(conn)
    const c = conn.client
    if (!c) return
    if (byId.get(c.clientId) === conn) byId.delete(c.clientId)
    safe(() => deps.onDisconnect(c))
  }

  function attach(ws: WebSocket, origin: string): void {
    const conn: Conn = { ws, origin, client: null, gone: false }
    conns.add(conn)
    ws.on('error', () => ws.terminate())

    let idleTimer: NodeJS.Timeout | null = null
    let helloTimer: NodeJS.Timeout | null = setTimeout(() => ws.terminate(), HELLO_MS)
    const armIdle = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => ws.terminate(), idleMs)
    }
    armIdle()

    ws.on('close', () => {
      if (idleTimer) clearTimeout(idleTimer)
      if (helloTimer) clearTimeout(helloTimer)
      release(conn)
    })

    const sendTo = (m: ToExtension) => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (ws.bufferedAmount > MAX_BUFFERED) {
        ws.terminate()
        return
      }
      try {
        ws.send(JSON.stringify(m), swallow)
      } catch {
        // The socket died under us; its close event cleans up.
      }
    }

    // Sent before anything arrives so the extension can tell this is Scalpel.
    sendTo({ type: 'welcome', app: 'scalpel', v: LINK_VERSION, version: deps.appVersion })

    ws.on('message', (data: RawData, isBinary: boolean) => {
      armIdle()
      if (isBinary) return
      const m = parseToApp(data.toString())
      if (!m) return
      if (m.type === 'hello') {
        if (conn.client) return
        if (helloTimer) clearTimeout(helloTimer)
        helloTimer = null
        // The versions are for diagnostics only: a mismatch doesn't refuse the link.
        // biome-ignore lint/suspicious/noConsole: one line per browser that links, for support logs
        console.info('[trade-link] extension connected', m.clientId, m.v, m.version)
        const client: LinkClient = { clientId: m.clientId, origin, send: sendTo }
        const older = byId.get(m.clientId)
        conn.client = client
        byId.set(m.clientId, conn)
        if (older) {
          release(older)
          older.ws.terminate()
        }
        safe(() => deps.onConnect(client))
        return
      }
      if (!conn.client) return
      if (m.type === 'ping') {
        sendTo({ type: 'pong' })
        return
      }
      const c = conn.client
      safe(() => deps.onMessage(c, m))
    })
  }

  async function onUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, g: number): Promise<void> {
    pending.add(socket)
    let allowed = false
    try {
      allowed = await deps.allowOrigin(req.headers.origin)
    } catch {
      allowed = false
    }
    pending.delete(socket)
    // The peer may have left, or stop() may have run, while we waited.
    if (socket.destroyed || g !== generation) {
      socket.destroy()
      return
    }
    if (!allowed) {
      socket.end(REFUSED, () => socket.destroy())
      return
    }
    try {
      wss.handleUpgrade(req, socket as never, head, (ws) => attach(ws, req.headers.origin ?? ''))
    } catch {
      socket.destroy()
    }
  }

  /** Resolves with the bound port, or null when this one can't be used. */
  function listen(port: number, g: number): Promise<number | null> {
    return new Promise((resolve) => {
      const s = http.createServer((_req, res) => {
        res.writeHead(404, { 'Content-Length': 0 })
        res.end()
      })
      s.on('connection', (sock) => sock.on('error', swallow))
      s.on('clientError', (_err, sock) => sock.destroy())
      s.on('upgrade', (req, sock, head) => {
        sock.on('error', swallow)
        void onUpgrade(req, sock, head, g)
      })
      // Kept after listening: a later server error must not crash main either.
      s.on('error', () => resolve(null))
      const onListening = () => {
        if (g !== generation) {
          // Resolve once the port is really free, so a start() queued behind stop() can reuse it.
          s.close(() => resolve(null))
          return
        }
        server = s
        resolve((s.address() as { port: number }).port)
      }
      try {
        s.listen(port, '127.0.0.1', onListening)
      } catch {
        // An invalid port throws instead of emitting 'error'.
        resolve(null)
      }
    })
  }

  async function attempt(g: number): Promise<number | null> {
    for (const port of ports) {
      if (g !== generation) return null
      const bound = await listen(port, g)
      if (bound !== null) return bound
    }
    // Everything was taken (often an old instance still shutting down): try again later.
    if (g === generation) {
      retryTimer = setTimeout(() => {
        retryTimer = null
        // Replaces the cached null, so a later start() reports the live port.
        startPromise = attempt(g)
      }, RETRY_MS)
    }
    return null
  }

  let stopping: Promise<void> | null = null

  async function doStop(previous: Promise<void> | null): Promise<void> {
    generation++
    if (retryTimer) clearTimeout(retryTimer)
    retryTimer = null
    const inFlight = startPromise
    startPromise = null
    for (const s of pending) s.destroy()
    pending.clear()
    await previous
    // An in-flight listen sees the new generation and closes itself.
    await inFlight
    for (const conn of [...conns]) {
      conn.ws.terminate()
      release(conn)
    }
    const s = server
    server = null
    if (s) {
      await new Promise<void>((resolve) => {
        s.close(() => resolve())
        s.closeAllConnections()
      })
    }
  }

  return {
    start() {
      if (!startPromise) {
        const g = generation
        // A start() after stop() waits for it, so the old stop can't close the new server.
        startPromise = (stopping ?? Promise.resolve()).then(() => attempt(g))
      }
      return startPromise
    },

    stop() {
      const mine: Promise<void> = doStop(stopping).finally(() => {
        if (stopping === mine) stopping = null
      })
      stopping = mine
      return mine
    },

    clients() {
      return [...conns].flatMap((c) => (c.client && !c.gone ? [c.client] : []))
    },

    disconnect(origin) {
      for (const conn of [...conns]) {
        if (conn.origin !== origin) continue
        conn.ws.terminate()
        release(conn)
      }
    },
  }
}
