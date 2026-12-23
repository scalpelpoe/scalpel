import net from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { DEV_EXTENSION_ID, isPinnedOrigin } from '@shared/trade-link/origins'
import { LINK_MAX_BYTES, type ToApp, type ToExtension } from '@shared/trade-link/protocol'
import { createLinkServer, type LinkClient, type LinkServer, type LinkServerDeps } from './server'

const ORIGIN = `chrome-extension://${DEV_EXTENSION_ID}`
const HELLO = JSON.stringify({ type: 'hello', v: 1, clientId: 'c1', version: '1.0.0' })
const OPENED = JSON.stringify({ type: 'opened', id: 1, ok: true })

const servers: LinkServer[] = []
const sockets: WebSocket[] = []
const blockers: net.Server[] = []

function make(over: Partial<LinkServerDeps> = {}) {
  const onConnect = vi.fn<(c: LinkClient) => void>()
  const onMessage = vi.fn<(c: LinkClient, m: Exclude<ToApp, { type: 'hello' | 'ping' }>) => void>()
  const onDisconnect = vi.fn<(c: LinkClient) => void>()
  const server = createLinkServer({
    appVersion: '9.9.9',
    allowOrigin: isPinnedOrigin,
    onConnect,
    onMessage,
    onDisconnect,
    ports: [0],
    ...over,
  })
  servers.push(server)
  return { server, onConnect, onMessage, onDisconnect }
}

/** A client that records every text frame from the first moment, so a welcome can't be missed. */
function connect(port: number, origin: string | null = ORIGIN) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, origin === null ? {} : { origin })
  sockets.push(ws)
  const frames: ToExtension[] = []
  ws.on('message', (d) => frames.push(JSON.parse(d.toString())))
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve())
    ws.once('error', reject)
  })
  const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)))
  return { ws, frames, opened, closed }
}

async function block(port = 0): Promise<net.Server> {
  const s = net.createServer()
  blockers.push(s)
  await new Promise<void>((resolve) => s.listen(port, '127.0.0.1', resolve))
  return s
}

const portOf = (s: net.Server) => (s.address() as net.AddressInfo).port
/** A port that was free a moment ago, for tests that must reuse the same one. */
async function freePort(): Promise<number> {
  const s = await block()
  const p = portOf(s)
  await new Promise<void>((resolve) => s.close(() => resolve()))
  return p
}

const tick = () => new Promise<void>((r) => setImmediate(r))

async function until(check: () => boolean) {
  for (let i = 0; i < 400 && !check(); i++) await new Promise((r) => setTimeout(r, 5))
  expect(check()).toBe(true)
}

afterEach(async () => {
  vi.useRealTimers()
  for (const ws of sockets.splice(0)) ws.terminate()
  await Promise.all(servers.splice(0).map((s) => s.stop()))
  await Promise.all(
    blockers.splice(0).map((b) => new Promise<void>((resolve) => (b.listening ? b.close(() => resolve()) : resolve()))),
  )
})

describe('createLinkServer', () => {
  it('welcomes a pinned extension and reports it after hello', async () => {
    const { server, onConnect } = make()
    const port = await server.start()
    expect(port).toBeGreaterThan(0)
    const c = connect(port as number)
    await c.opened
    await until(() => c.frames.length === 1)
    expect(c.frames[0]).toEqual({ type: 'welcome', app: 'scalpel', v: 1, version: '9.9.9' })
    expect(onConnect).not.toHaveBeenCalled()
    c.ws.send(HELLO)
    await until(() => onConnect.mock.calls.length === 1)
    expect(onConnect.mock.calls[0][0]).toMatchObject({ clientId: 'c1', origin: ORIGIN })
    expect(server.clients()).toHaveLength(1)
  })

  it('logs each hello with the id and both versions', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    const { server, onConnect } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    // A second hello on the same socket is ignored, so it logs nothing.
    c.ws.send(HELLO)
    await until(() => onConnect.mock.calls.length === 1)
    await tick()
    expect(log.mock.calls).toEqual([['[trade-link] extension connected', 'c1', 1, '1.0.0']])
    log.mockRestore()
  })

  it('refuses any other origin before the upgrade', async () => {
    const { server, onConnect } = make()
    const port = (await server.start()) as number
    for (const origin of ['https://evil.example', `chrome-extension://${DEV_EXTENSION_ID}x`, null]) {
      const c = connect(port, origin)
      await expect(c.opened).rejects.toThrow('Unexpected server response: 403')
    }
    await tick()
    expect(onConnect).not.toHaveBeenCalled()
  })

  it('answers plain HTTP with 404 and no body', async () => {
    const { server } = make()
    const port = await server.start()
    const res = await fetch(`http://127.0.0.1:${port}/`)
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('answers ping with pong', async () => {
    const { server } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    c.ws.send(JSON.stringify({ type: 'ping' }))
    await until(() => c.frames.some((f) => f.type === 'pong'))
  })

  it('ignores junk and keeps the connection', async () => {
    const { server, onMessage } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    c.ws.send('{')
    c.ws.send(JSON.stringify({ type: 'nope' }))
    c.ws.send(Buffer.from([1, 2, 3]))
    c.ws.send(OPENED)
    await until(() => onMessage.mock.calls.length === 1)
    expect(onMessage.mock.calls[0][1]).toEqual({ type: 'opened', id: 1, ok: true })
    expect(c.ws.readyState).toBe(WebSocket.OPEN)
  })

  it('ignores messages sent before hello', async () => {
    const { server, onMessage } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(OPENED)
    c.ws.send(JSON.stringify({ type: 'ping' }))
    c.ws.send(HELLO)
    c.ws.send(OPENED)
    await until(() => onMessage.mock.calls.length >= 1)
    await tick()
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(c.frames.filter((f) => f.type === 'pong')).toHaveLength(0)
  })

  it('drops a client that sends a frame over LINK_MAX_BYTES', async () => {
    const { server, onDisconnect } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    await until(() => server.clients().length === 1)
    c.ws.send('x'.repeat(LINK_MAX_BYTES + 1))
    await c.closed
    await until(() => onDisconnect.mock.calls.length === 1)
    expect(server.clients()).toHaveLength(0)
  })

  it('drops a client that goes quiet', async () => {
    const { server, onDisconnect } = make({ idleMs: 50 })
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    await c.closed
    await until(() => onDisconnect.mock.calls.length === 1)
  })

  it('drops a client that never says hello', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { server } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    await vi.advanceTimersByTimeAsync(5_000)
    await c.closed
  })

  it('replaces an older socket that uses the same clientId', async () => {
    const { server, onConnect, onDisconnect } = make()
    const port = (await server.start()) as number
    const a = connect(port)
    await a.opened
    a.ws.send(HELLO)
    await until(() => onConnect.mock.calls.length === 1)
    const b = connect(port)
    await b.opened
    b.ws.send(HELLO)
    await until(() => onConnect.mock.calls.length === 2)
    await a.closed
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    expect(onDisconnect.mock.calls[0][0]).toBe(onConnect.mock.calls[0][0])
    expect(server.clients()).toHaveLength(1)
    expect(server.clients()[0]).toBe(onConnect.mock.calls[1][0])
  })

  it('sends messages to a client', async () => {
    const { server, onConnect } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    await until(() => onConnect.mock.calls.length === 1)
    onConnect.mock.calls[0][0].send({ type: 'open', id: 7, url: 'https://www.pathofexile.com/trade/search/x' })
    await until(() => c.frames.some((f) => f.type === 'open'))
  })

  it('falls through to the next port when one is taken', async () => {
    const taken = await block()
    const { server } = make({ ports: [portOf(taken), 0] })
    const port = await server.start()
    expect(port).not.toBe(portOf(taken))
    expect(port).toBeGreaterThan(0)
  })

  it('returns null and retries when every port is taken', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const taken = await block()
    const p = portOf(taken)
    const { server } = make({ ports: [p] })
    expect(await server.start()).toBeNull()
    await new Promise<void>((resolve) => taken.close(() => resolve()))
    await vi.advanceTimersByTimeAsync(30_000)
    let open = false
    for (let i = 0; i < 200 && !open; i++) {
      open = await new Promise<boolean>((resolve) => {
        const s = net.connect(p, '127.0.0.1')
        s.once('connect', () => (s.destroy(), resolve(true)))
        s.once('error', () => resolve(false))
      })
      if (!open) await tick()
    }
    expect(open).toBe(true)
    expect(await server.start()).toBe(p)
    await server.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stop() closes clients and frees the port', async () => {
    const { server, onDisconnect } = make()
    const port = (await server.start()) as number
    const c = connect(port)
    await c.opened
    c.ws.send(HELLO)
    await until(() => server.clients().length === 1)
    await server.stop()
    await c.closed
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    const again = make({ ports: [port] })
    expect(await again.server.start()).toBe(port)
  })

  it('stop() during the retry wait leaves no timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const taken = await block()
    const { server } = make({ ports: [portOf(taken)] })
    expect(await server.start()).toBeNull()
    expect(vi.getTimerCount()).toBe(1)
    await server.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stop() during start() leaves nothing listening', async () => {
    const port = await freePort()
    const { server } = make({ ports: [port] })
    const started = server.start()
    // Let the deferred attempt reach listen() so stop() really lands mid-start.
    await Promise.resolve()
    await Promise.resolve()
    await server.stop()
    expect(await started).toBeNull()
    const probe = await block(port)
    expect(probe.listening).toBe(true)
  })

  // stop() and start() must run synchronously inside a macrotask or nextTick callback: after an await
  // they run in a microtask and the old code happened to survive.
  it('a start() right after a stop() during start() opens a working server', async () => {
    const port = await freePort()
    const { server } = make({ ports: [port] })
    const second = await new Promise<number | null>((resolve) =>
      setImmediate(() => {
        void server.start()
        process.nextTick(() => {
          void server.stop()
          void server.start().then(resolve)
        })
      }),
    )
    expect(second).toBe(port)
    await connect(port).opened
  })

  it('stop() then start() on a running server reuses the same port', async () => {
    const port = await freePort()
    const { server } = make({ ports: [port] })
    expect(await server.start()).toBe(port)
    const second = await new Promise<number | null>((resolve) =>
      setImmediate(() => {
        void server.stop()
        void server.start().then(resolve)
      }),
    )
    expect(second).toBe(port)
    await connect(port).opened
  })

  it('resolves null for an invalid port instead of rejecting', async () => {
    const { server } = make({ ports: [99999] })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(await server.start()).toBeNull()
  })

  it('terminates a client that never reads its replies', async () => {
    const { server, onConnect, onDisconnect } = make()
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    await until(() => onConnect.mock.calls.length === 1)
    c.ws.pause()
    const link = onConnect.mock.calls[0][0]
    const big = JSON.stringify({ type: 'open', id: 1, url: `https://x/${'a'.repeat(900_000)}` })
    for (let i = 0; i < 200 && onDisconnect.mock.calls.length === 0; i++) {
      link.send(JSON.parse(big))
      await tick()
    }
    await until(() => onDisconnect.mock.calls.length === 1)
  })

  it('start() twice opens one server', async () => {
    const { server } = make()
    const [a, b] = await Promise.all([server.start(), server.start()])
    expect(a).toBe(b)
    expect(await server.start()).toBe(a)
  })

  it('disconnect() drops only the connections from that origin', async () => {
    const OTHER = 'moz-extension://5ca1be1f-0000-4000-8000-00000000f1fe'
    const { server, onConnect, onDisconnect } = make({ allowOrigin: () => true })
    const port = (await server.start())!
    const a = connect(port)
    const b = connect(port, OTHER)
    await Promise.all([a.opened, b.opened])
    a.ws.send(HELLO)
    b.ws.send(HELLO.replace('c1', 'c2'))
    await until(() => onConnect.mock.calls.length === 2)
    server.disconnect(OTHER)
    await b.closed
    expect(onDisconnect.mock.calls.map(([c]) => c.clientId)).toEqual(['c2'])
    expect(server.clients().map((c) => c.clientId)).toEqual(['c1'])
  })

  it('survives a client that vanishes while allowOrigin is pending', async () => {
    let release: (ok: boolean) => void = () => {}
    const allowOrigin = vi.fn(() => new Promise<boolean>((resolve) => (release = resolve)))
    const { server, onConnect } = make({ allowOrigin })
    const c = connect((await server.start()) as number)
    const rejected = c.opened.catch(() => {})
    await until(() => allowOrigin.mock.calls.length === 1)
    c.ws.terminate()
    await rejected
    release(true)
    await tick()
    expect(onConnect).not.toHaveBeenCalled()
    expect(server.clients()).toHaveLength(0)
  })

  it('stop() while allowOrigin is pending drops the upgrade', async () => {
    let release: (ok: boolean) => void = () => {}
    const allowOrigin = vi.fn(() => new Promise<boolean>((resolve) => (release = resolve)))
    const { server } = make({ allowOrigin })
    const c = connect((await server.start()) as number)
    const rejected = c.opened.catch(() => {})
    await until(() => allowOrigin.mock.calls.length === 1)
    await server.stop()
    release(true)
    await rejected
    expect(c.ws.readyState).not.toBe(WebSocket.OPEN)
  })

  it('treats a throwing allowOrigin as a refusal', async () => {
    const { server } = make({
      allowOrigin: () => {
        throw new Error('boom')
      },
    })
    const c = connect((await server.start()) as number)
    await expect(c.opened).rejects.toThrow('Unexpected server response: 403')
  })

  it('a throwing onMessage does not close the link', async () => {
    const onMessage = vi.fn(() => {
      throw new Error('boom')
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { server } = make({ onMessage })
    const c = connect((await server.start()) as number)
    await c.opened
    c.ws.send(HELLO)
    c.ws.send(OPENED)
    c.ws.send(OPENED)
    await until(() => onMessage.mock.calls.length === 2)
    expect(log).toHaveBeenCalledWith('[trade-link] handler threw', expect.any(Error))
    log.mockRestore()
    c.ws.send(JSON.stringify({ type: 'ping' }))
    await until(() => c.frames.some((f) => f.type === 'pong'))
    expect(c.ws.readyState).toBe(WebSocket.OPEN)
  })
})
