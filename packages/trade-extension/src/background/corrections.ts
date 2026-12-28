import { asRecord, hiddenOn, MAX_RECORDS, MAX_TEXT } from '../mod-pools/listings'
import type { Fixes } from '../mod-pools/resolve'
import type { ModPools } from '../mod-pools/types'
import type { Game } from '../site/location'
import type { KeyValueStore } from '../storage/kv'
import { isObj, type RemoteJson } from './remote-json'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_AGE_MS = 120 * DAY_MS
/** Per game. */
const MAX_STORED = 3000

/** Listings from the results that the site loaded. */
export interface LearnRequest {
  type: 'itemModsLearn'
  game: Game
  league: string
  /** The category that was searched. */
  category: string | null
  records: unknown[]
}

export interface LearnReply {
  /** New corrections stored. */
  learned: number
  /** Stats on the items that could be judged. */
  mods: number
  /** Those of them that the data file alone hides. */
  hidden: { item: string; id: string }[]
}

/** Structural check of an untrusted message: the page can forge the listings. */
export function isLearnRequest(m: unknown): m is LearnRequest {
  const isText = (v: unknown) => typeof v === 'string' && v.length <= MAX_TEXT
  return (
    isObj(m) &&
    m.type === 'itemModsLearn' &&
    (m.game === 'poe1' || m.game === 'poe2') &&
    isText(m.league) &&
    (m.category === null || isText(m.category)) &&
    Array.isArray(m.records)
  )
}

const PERMANENT = 'standard hardcore hc softcore ruthless r ssf solo self-found trade'.split(' ')

/**
 * Items of the permanent leagues have old mods that nobody can make any more. A private league can be a
 * permanent one under any name, and no name at all says nothing.
 */
function teaches(league: string): boolean {
  if (/\(PL\d+\)/i.test(league)) return false
  const words = league.toLowerCase().split(/\s+/).filter(Boolean)
  return !words.every((word) => PERMANENT.includes(word))
}

/** Key of `Fixes` -> stat id -> when a listing last had it. */
type Seen = Map<string, Map<string, number>>

/** What is not of that shape, or too old, is left out. */
function parse(stored: unknown, now: number): Seen {
  const seen: Seen = new Map()
  if (!isObj(stored) || Array.isArray(stored)) return seen
  for (const [key, ids] of Object.entries(stored)) {
    if (!isObj(ids) || Array.isArray(ids)) continue
    const valid = Object.entries(ids).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number' && now - entry[1] < MAX_AGE_MS,
    )
    if (valid.length) seen.set(key, new Map(valid))
  }
  return seen
}

/** The form that is stored, without those seen longest ago when there are too many. */
function pack(seen: Seen): Record<string, Record<string, number>> {
  const newest = [...seen]
    .flatMap(([key, ids]) => [...ids].map(([id, at]) => ({ key, id, at })))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_STORED)
  const byKey = new Map<string, [string, number][]>()
  for (const { key, id, at } of newest) {
    const list = byKey.get(key)
    if (list) list.push([id, at])
    else byKey.set(key, [[id, at]])
  }
  return Object.fromEntries([...byKey].map(([key, ids]) => [key, Object.fromEntries(ids)]))
}

export interface Corrections {
  get(game: Game): Promise<Fixes>
  learn(m: LearnRequest): Promise<LearnReply>
}

/**
 * What the item mod filter wrongly hides, learned from the listings that the site loads anyway. It is kept in
 * this browser and goes nowhere else. Make only one: it takes turns with itself, so that two tabs lose nothing.
 */
export function createCorrections(deps: {
  kv: KeyValueStore
  pools: RemoteJson<ModPools>
  now(): number
}): Corrections {
  const storeKey = (game: Game) => `mod-fixes:${game}`
  const read = async (game: Game) => parse(await deps.kv.get<unknown>(storeKey(game)), deps.now())

  /** Returns how many are new. Every write goes to every open tab, so nothing is written without need. */
  async function store(game: Game, found: { key: string; id: string }[]): Promise<number> {
    if (!found.length) return 0
    const seen = await read(game)
    const now = deps.now()
    let learned = 0
    let changed = false
    for (const { key, id } of found) {
      let ids = seen.get(key)
      if (!ids) seen.set(key, (ids = new Map()))
      const last = ids.get(id)
      if (last !== undefined && now - last <= DAY_MS) continue
      if (last === undefined) learned++
      ids.set(id, now)
      changed = true
    }
    if (changed) await deps.kv.set(storeKey(game), pack(seen))
    return learned
  }

  let queue: Promise<unknown> = Promise.resolve()

  return {
    async get(game) {
      return Object.fromEntries([...(await read(game))].map(([key, ids]) => [key, [...ids.keys()]]))
    },
    async learn({ game, league, category, records }) {
      const reply: LearnReply = { learned: 0, mods: 0, hidden: [] }
      if (!teaches(league)) return reply
      const pools = await deps.pools.get(game)
      if (!pools) return reply
      const found: { key: string; id: string }[] = []
      for (const raw of records.slice(0, MAX_RECORDS)) {
        const record = asRecord(raw)
        if (!record) continue
        const judged = hiddenOn(pools, record, category)
        if (!judged.length) continue
        if (record.identified) reply.mods += record.ids.length
        for (const { key, ids } of judged) for (const id of ids) found.push({ key, id })
        // Once, however many searches it corrects.
        const item = record.name ?? record.type
        for (const id of new Set(judged.flatMap((j) => j.ids))) reply.hidden.push({ item, id })
      }
      const turn = queue.then(() => store(game, found)).catch(() => 0)
      queue = turn
      return { ...reply, learned: await turn }
    },
  }
}
