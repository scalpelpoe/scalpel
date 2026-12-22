import { createStore, type StoreApi } from 'zustand/vanilla'
import type { ChangeHub, KeyValueStore } from './kv'
import { backupKey, isFutureVersion, KEYS, type Normalized, STORAGE_SCHEMA_VERSION } from './schema'

/** What kv holds for each slice. */
export interface Envelope<V> {
  rev: number
  writer: string
  data: V
}

export interface PersistedBase {
  ready: boolean
  /** Stored data came from a newer build: reads work, every mutation throws and nothing is written. */
  readOnly: boolean
  /** Last kv write failure, cleared by the next successful write. */
  saveError: string | null
}

interface PersistOpts<S extends PersistedBase, V> {
  kv: KeyValueStore
  hub: ChangeHub
  key: string
  normalize: (raw: unknown) => Normalized<V>
  /** Picks the persisted slice out of state. Must return a stable reference while unchanged. */
  select: (s: S) => V
  /** Turns a persisted slice into a state patch. */
  apply: (v: V) => Partial<S>
  /** `set` is guarded: it throws before hydrate and when read-only. */
  build: (set: StoreApi<S>['setState'], get: StoreApi<S>['getState']) => Omit<S, keyof PersistedBase>
}

export type PersistedStore<S> = StoreApi<S> & {
  /** Loads from kv and starts listening to external changes. */
  hydrate(): Promise<void>
  dispose(): void
}

const isEnvelope = (v: unknown): v is Envelope<unknown> =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as Envelope<unknown>).rev === 'number' &&
  typeof (v as Envelope<unknown>).writer === 'string' &&
  'data' in (v as object)

const newWriterId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

/**
 * Zustand store whose selected slice is persisted to kv as `{ rev, writer, data }`.
 * All kv I/O for the slice runs through one serial queue (hydrate first), so our writes and
 * re-reads can never interleave or resolve out of order:
 * - A local mutation updates state synchronously, then queues one write job (coalesced) that writes
 *   the state as of execution time, with `rev = localRev + 1`.
 * - A change from another writer queues one re-read job (coalesced). The job applies what kv holds
 *   now, unless that is our own write, or a local write is pending (it will overwrite kv anyway).
 *   Revs are only a floor for our next write, never a gate.
 * Concurrent edits from two tabs are last-writer-wins at slice granularity; this is deliberate.
 */
export function createPersistedStore<S extends PersistedBase, V>(o: PersistOpts<S, V>): PersistedStore<S> {
  const writer = newWriterId()
  let localRev = 0
  let applyingExternal = false
  let writeQueued = false
  let rereadQueued = false
  let unsub: (() => void) | null = null
  let chain: Promise<unknown> = Promise.resolve()
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = chain.then(job)
    chain = run.catch(() => undefined)
    return run
  }
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

  const guardedSet = ((partial: unknown, replace?: boolean) => {
    const st = store.getState()
    if (!st.ready) throw new Error('store not ready')
    if (st.readOnly) throw new Error('storage is from a newer version')
    // biome-ignore lint/suspicious/noExplicitAny: forwarding zustand's overloaded setState
    return (store.setState as any)(partial, replace)
  }) as StoreApi<S>['setState']

  const store = createStore<S>(
    (_set, get) => ({ ready: false, readOnly: false, saveError: null, ...o.build(guardedSet, get) }) as S,
  )
  let last: V = o.select(store.getState())

  const writeJob = async () => {
    writeQueued = false
    const st = store.getState()
    if (st.readOnly) return
    localRev += 1
    const env: Envelope<V> = { rev: localRev, writer, data: o.select(st) }
    try {
      await o.kv.set(o.key, env)
      if (store.getState().saveError !== null) store.setState({ saveError: null } as Partial<S>)
    } catch (e) {
      store.setState({ saveError: msg(e) } as Partial<S>)
    }
  }

  store.subscribe((s) => {
    if (applyingExternal || !s.ready || s.readOnly) return
    const v = o.select(s)
    if (Object.is(v, last)) return
    last = v
    if (writeQueued) return
    writeQueued = true
    void enqueue(writeJob)
  })

  const applyExternal = (value: V) => {
    applyingExternal = true
    last = value
    store.setState(o.apply(value) as Partial<S>)
    applyingExternal = false
  }

  const rereadJob = async () => {
    rereadQueued = false
    if (writeQueued) return
    let raw: unknown
    try {
      raw = await o.kv.get<unknown>(o.key)
    } catch {
      return
    }
    if (writeQueued) return // a local mutation landed during the read; its write will follow
    if (isEnvelope(raw)) {
      if (raw.writer === writer) return
      localRev = Math.max(localRev, raw.rev)
      applyExternal(o.normalize(raw.data).value)
    } else {
      applyExternal(o.normalize(raw).value)
    }
  }

  const hydrateJob = async () => {
    const storedVersion = await o.kv.get<unknown>(KEYS.version)
    const readOnly = isFutureVersion(storedVersion)
    const raw = await o.kv.get<unknown>(o.key)
    const body = isEnvelope(raw) ? raw.data : raw
    if (isEnvelope(raw)) localRev = Math.max(localRev, raw.rev)
    const { value, dirty } = o.normalize(body)
    let readOnlyNow = readOnly
    let hydrateError: string | null = null
    if (dirty && !readOnly) {
      try {
        if ((await o.kv.get(backupKey(o.key))) === undefined) await o.kv.set(backupKey(o.key), raw)
      } catch (e) {
        // Losing the raw data is worse than being read-only.
        readOnlyNow = true
        hydrateError = msg(e)
      }
    }
    if (storedVersion === undefined && !readOnlyNow) {
      try {
        await o.kv.set(KEYS.version, STORAGE_SCHEMA_VERSION)
      } catch (e) {
        hydrateError = msg(e)
      }
    }
    applyExternal(value)
    store.setState({ ready: true, readOnly: readOnlyNow, saveError: hydrateError } as Partial<S>)
  }

  return Object.assign(store, {
    hydrate() {
      unsub?.()
      // Registered before hydrate runs; events just queue a re-read behind it.
      unsub = o.hub((k, nv) => {
        if (k !== o.key || (isEnvelope(nv) && nv.writer === writer)) return
        if (rereadQueued) return
        rereadQueued = true
        void enqueue(rereadJob)
      })
      return enqueue(hydrateJob)
    },
    dispose() {
      unsub?.()
      unsub = null
    },
  })
}
