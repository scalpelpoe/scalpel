import { type LookupAnswer, readLookup, type SearchLookup } from './lookup'
import { type FetchTapMessage, MAX_SEARCH_IDS, parseLivePath, TAP_SOURCE, type TapMessage } from './messages'

const TRADE_RE = /\/api\/trade2?\/(search|fetch)\//
const LIVE_RE = /^\/api\/trade2?\/live\//
/** The shortest wait the site gives for listings, for a 429 that doesn't say. */
const UNKNOWN_WAIT_S = 10

/** Classify a request URL; null when it is not a trade API call on the page origin. */
function classify(win: Window, rawUrl: string): { kind: 'search' | 'fetch'; url: string } | null {
  try {
    const u = new URL(rawUrl, win.document?.baseURI || win.location.href)
    if (u.origin !== win.location.origin) return null
    const m = TRADE_RE.exec(u.pathname + '/')
    if (!m) return null
    return { kind: m[1] as 'search' | 'fetch', url: u.pathname + u.search }
  } catch {
    return null
  }
}

/** Path of a live-search socket on the page host; null for any other. Takes the socket's own address, which the
 *  browser made absolute: the page may give a relative or https one. */
function livePath(win: Window, address: string): string | null {
  try {
    const u = new URL(address)
    return u.protocol === 'wss:' && u.host === win.location.host && LIVE_RE.test(u.pathname) ? u.pathname : null
  } catch {
    return null
  }
}

function parseBody(body: unknown): unknown {
  if (typeof body !== 'string') return null
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

function emit(post: (m: TapMessage) => void, kind: 'search' | 'fetch', url: string, request: unknown, json: unknown) {
  try {
    if (typeof json !== 'object' || json === null) return
    if (kind === 'fetch') {
      const result = (json as { result?: unknown }).result
      if (!Array.isArray(result)) return
      post({ source: TAP_SOURCE, kind, url, response: { result } as FetchTapMessage['response'] })
    } else {
      const { id, total, result } = json as { id?: unknown; total?: unknown; result?: unknown }
      if (typeof id !== 'string' || typeof total !== 'number') return
      const ids = Array.isArray(result)
        ? result.filter((r): r is string => typeof r === 'string').slice(0, MAX_SEARCH_IDS)
        : []
      post({ source: TAP_SOURCE, kind, url, request, response: { id, total, result: ids } })
    }
  } catch {
    // never let observation break the page
  }
}

/** On `window`: the uninstall function of the tap that runs. */
export const TAP_KEY = '__scalpelTradeUninstallTap'

/**
 * Read-only observer of the trade site's own search, fetch and live socket traffic. Returns an uninstall function.
 *
 * When Firefox updates the extension it runs the scripts again in open tabs. The old tap still works then: it is part
 * of the page. It also has what a new one can't get any more (the last search, its lookup, the live socket), so it
 * stays and no second one starts.
 */
export function installTap(win: Window, rawPost: (m: TapMessage | LookupAnswer) => void): () => void {
  const slot = win as unknown as Record<string, unknown>
  const running = slot[TAP_KEY]
  if (typeof running === 'function') return running as () => void
  let active = true
  let lastSearch: { id: string; result: string[]; request: unknown } | null = null
  const post = (m: TapMessage) => {
    if (!active) return
    if (m.kind === 'search') lastSearch = { id: m.response.id, result: m.response.result, request: m.request }
    rawPost(m)
  }
  /** The newest lookup of a search from its address: a GET on the search path. */
  let lookup: Promise<SearchLookup> | null = null
  const origFetch = win.fetch
  const fetchWrapper = function (this: unknown, ...args: Parameters<typeof fetch>) {
    // A Request body is consumed by fetch(), so clone it first (synchronously) when we need to read it.
    let requestCopy: Request | null = null
    try {
      const i0 = args[0]
      if (typeof Request !== 'undefined' && i0 instanceof Request && args[1]?.body == null) {
        const h = classify(win, i0.url)
        if (h?.kind === 'search') requestCopy = i0.clone()
      }
    } catch {
      // ignore
    }
    const p = origFetch.apply(this ?? win, args)
    try {
      const input = args[0]
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url
      const hit = classify(win, url)
      const method = args[1]?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')
      if (hit?.kind === 'search' && method.toUpperCase() === 'GET')
        lookup = p.then(readLookup).catch(() => ({ status: 0, retryAfter: null, message: '' }))
      if (hit) {
        const init = args[1]
        let requestBody: Promise<unknown> = Promise.resolve(parseBody(init?.body))
        if (requestCopy) requestBody = requestCopy.text().then(parseBody, () => null)
        // Registered before the caller's handlers, so clone() runs before the body can be consumed.
        p.then(
          (res) => {
            try {
              if (hit.kind === 'fetch' && res.status === 429) {
                const wait = Number(res.headers.get('retry-after'))
                post({ source: TAP_SOURCE, kind: 'limited', wait: wait > 0 ? wait : UNKNOWN_WAIT_S })
                return
              }
              res
                .clone()
                .json()
                .then(
                  (json) =>
                    requestBody.then((request) => {
                      if (active) emit(post, hit.kind, hit.url, request, json)
                    }),
                  () => {},
                )
            } catch {
              // ignore
            }
          },
          () => {},
        )
      }
    } catch {
      // ignore
    }
    return p
  } as typeof fetch
  win.fetch = fetchWrapper

  const Xhr = (win as Window & typeof globalThis).XMLHttpRequest
  const proto = Xhr?.prototype
  const origOpen = proto?.open
  const origSend = proto?.send
  const wrappers: { open?: unknown; send?: unknown } = {}
  const urls = new WeakMap<object, string>()
  if (proto && origOpen && origSend) {
    const openWrapper = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      try {
        urls.set(this, String(url))
      } catch {
        // ignore
      }
      return (origOpen as (...a: unknown[]) => void).call(this, method, url, ...rest)
    } as typeof proto.open
    proto.open = openWrapper
    wrappers.open = openWrapper
    const sendWrapper = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      try {
        const raw = urls.get(this)
        const hit = raw ? classify(win, raw) : null
        if (hit) {
          const request = parseBody(body)
          this.addEventListener('load', () => {
            try {
              const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : null
              const json = text !== null ? JSON.parse(text) : this.responseType === 'json' ? this.response : null
              if (active) emit(post, hit.kind, hit.url, request, json)
            } catch {
              // ignore
            }
          })
        }
      } catch {
        // ignore
      }
      return origSend.call(this, body)
    }
    proto.send = sendWrapper
    wrappers.send = sendWrapper
  }

  // A Proxy keeps the statics, instanceof and subclassing of the real constructor.
  const sockets = win as Window & typeof globalThis
  const OrigSocket = sockets.WebSocket
  // Not the socket's own method: a page subclass may override it, and its constructor hasn't finished yet.
  const listen = sockets.EventTarget?.prototype.addEventListener
  /** The newest live socket, open or not. */
  let live: { socket: WebSocket; url: string } | null = null
  const postLive = (url: string) => {
    try {
      const search = lastSearch && parseLivePath(url)?.slug === lastSearch.id ? lastSearch : null
      const { result: results, request } = search ?? { result: [], request: null }
      post({ source: TAP_SOURCE, kind: 'live', url, results, request })
    } catch {
      // ignore
    }
  }
  let socketWrapper: typeof WebSocket | undefined
  if (OrigSocket) {
    socketWrapper = new Proxy(OrigSocket, {
      construct(target, args, newTarget) {
        const socket = Reflect.construct(target, args, newTarget) as WebSocket
        try {
          const url = livePath(win, socket.url)
          if (url) {
            live = { socket, url }
            ;(listen ?? socket.addEventListener).call(socket, 'open', () => postLive(url), { once: true })
          }
        } catch {
          // ignore
        }
        return socket
      },
    })
    sockets.WebSocket = socketWrapper
  }

  // The content script asks once it listens: a live socket may have opened before that.
  const onMessage = (event: MessageEvent) => {
    try {
      if (event.source !== win || event.origin !== win.location.origin) return
      if (event.data?.source !== TAP_SOURCE) return
      if (event.data.kind === 'lookup?')
        void Promise.resolve(lookup).then((l) => {
          if (active) rawPost({ source: TAP_SOURCE, kind: 'lookup', lookup: l })
        })
      if (event.data.kind !== 'sync') return
      if (live?.socket.readyState === 1) postLive(live.url)
    } catch {
      // ignore
    }
  }
  win.addEventListener?.('message', onMessage)

  const hist = win.history
  const origPush = hist?.pushState
  const origReplace = hist?.replaceState
  const histWrappers: { push?: unknown; replace?: unknown } = {}
  const postRoute = () => {
    try {
      post({ source: TAP_SOURCE, kind: 'route', url: win.location.href })
    } catch {
      // ignore
    }
  }
  if (hist && origPush && origReplace) {
    const pushWrapper = function (this: History, ...a: Parameters<History['pushState']>) {
      const r = origPush.apply(this, a)
      postRoute()
      return r
    }
    const replaceWrapper = function (this: History, ...a: Parameters<History['replaceState']>) {
      const r = origReplace.apply(this, a)
      postRoute()
      return r
    }
    hist.pushState = pushWrapper
    hist.replaceState = replaceWrapper
    histWrappers.push = pushWrapper
    histWrappers.replace = replaceWrapper
  }
  win.addEventListener?.('popstate', postRoute)

  const uninstall = () => {
    active = false
    win.removeEventListener?.('popstate', postRoute)
    win.removeEventListener?.('message', onMessage)
    if (hist && origPush && origReplace) {
      if (hist.pushState === histWrappers.push) hist.pushState = origPush
      if (hist.replaceState === histWrappers.replace) hist.replaceState = origReplace
    }
    if (win.fetch === fetchWrapper) win.fetch = origFetch
    if (OrigSocket && sockets.WebSocket === socketWrapper) sockets.WebSocket = OrigSocket
    if (proto && origOpen && origSend) {
      if (proto.open === wrappers.open) proto.open = origOpen
      if (proto.send === wrappers.send) proto.send = origSend
    }
    if (slot[TAP_KEY] === uninstall) slot[TAP_KEY] = undefined
  }
  try {
    slot[TAP_KEY] = uninstall
  } catch {
    // the page has locked the key: only a later tap would miss it
  }
  return uninstall
}
