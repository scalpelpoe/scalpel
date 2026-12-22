import { TAP_SOURCE } from './messages'

/** How the site's own lookup of the search in the address went. The page shows one message for every failure. */
export interface SearchLookup {
  /** The HTTP status, 0 when no answer came back. */
  status: number
  /** Seconds the site asks to wait, from `Retry-After`. */
  retryAfter: number | null
  /** The site's own error text, '' when it gave none. */
  message: string
}

export interface LookupQuestion {
  source: typeof TAP_SOURCE
  kind: 'lookup?'
}

export interface LookupAnswer {
  source: typeof TAP_SOURCE
  kind: 'lookup'
  lookup: SearchLookup | null
}

const MAX_MESSAGE = 160

export async function readLookup(res: Response): Promise<SearchLookup> {
  const wait = Number(res.headers.get('retry-after') || Number.NaN)
  let message = ''
  if (!res.ok) {
    try {
      const body = (await res.clone().json()) as { error?: { message?: unknown } } | null
      if (typeof body?.error?.message === 'string') message = body.error.message.slice(0, MAX_MESSAGE)
    } catch {
      // not JSON: the status has to do
    }
  }
  return { status: res.status, retryAfter: Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : null, message }
}

const isLookup = (v: unknown): v is SearchLookup => {
  const l = v as Partial<SearchLookup> | null
  return (
    typeof l === 'object' &&
    l !== null &&
    typeof l.status === 'number' &&
    (l.retryAfter === null || typeof l.retryAfter === 'number') &&
    typeof l.message === 'string'
  )
}

/** Asks the tap how the lookup went. Null: the site never sent one. Undefined: the tap didn't answer. */
export function askForLookup(win: Window, timeoutMs = 1000): Promise<SearchLookup | null | undefined> {
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as Partial<LookupAnswer> | null
      if (event.source !== win || data?.source !== TAP_SOURCE || data.kind !== 'lookup') return
      if (data.lookup === null || isLookup(data.lookup)) finish(data.lookup)
    }
    const timer = setTimeout(() => finish(undefined), timeoutMs)
    function finish(l: SearchLookup | null | undefined) {
      clearTimeout(timer)
      win.removeEventListener('message', onMessage)
      resolve(l)
    }
    win.addEventListener('message', onMessage)
    win.postMessage({ source: TAP_SOURCE, kind: 'lookup?' } satisfies LookupQuestion, win.location.origin)
  })
}
