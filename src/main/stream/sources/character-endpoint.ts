import { normalizePoeAccount } from '@shared/poe-account'
import { z } from 'zod'
import { gggClassName, gggToNinjaCharacter, parseGggCharacterResponse } from './ggg-character'
import type { NinjaCharacter } from './ninja-types'
import { dropNulls, type PoeNinjaSource, type ProfileCharacter, SourceError } from './poe-ninja'

/** ExileCompass serves a streamer's own characters from GGG's API: the streamer signs in
 *  with Path of Exile there, gets a key, and pastes it into Scalpel. The key maps to one
 *  account, so no route takes an account name. Contract: docs/specs/stream-character-endpoint.md. */
export const CHARACTER_ENDPOINT = 'https://exilecompass.com'
/** Where the streamer signs in and creates, replaces or revokes their key. */
export const CHARACTER_KEY_URL = `${CHARACTER_ENDPOINT}/scalpel`
/** The snapshot's `source.kind` for characters read this way. */
export const CHARACTER_ENDPOINT_KIND = 'exilecompass'

export const LIST_REFRESH_MS = 10 * 60 * 1000
export const CHARACTER_REFRESH_MS = 60 * 1000

const NAME = 'ExileCompass'
const enc = encodeURIComponent

export interface EndpointResponse {
  status: number
  headers: { get(name: string): string | null }
  json(): Promise<unknown>
}

export type EndpointFetch = (url: string, headers: Record<string, string>) => Promise<EndpointResponse>

/** A source the streamer unlocks with a key. It knows the account itself, so the
 *  `account` its methods are handed is only a fallback label. */
export interface KeyedSource extends PoeNinjaSource {
  /** The snapshot's `source.kind`. */
  readonly kind: string
  /** How soon the publisher should look again. */
  refreshMs(): number
  /** Read the account's characters with `key`, without touching the stored one. Throws
   *  what a publish would throw, so a bad key is caught when it is pasted. */
  verify(key: string): Promise<{ account: string | null }>
}

const ListSchema = z.object({
  schema: z.literal(1),
  account: z.string().nullish().catch(null),
  fetchedUtc: z.string(),
  characters: z.array(z.unknown()),
})

const ListRowSchema = z.object({
  name: z.string(),
  class: z.string().optional().catch(undefined),
  league: z.string().optional().catch(undefined),
  level: z.number().optional().catch(undefined),
  current: z.boolean().optional().catch(undefined),
})

const ErrorSchema = z.object({ error: z.object({ code: z.string() }) })

interface ListCache {
  account: string | null
  fetchedUtc: string
  rows: z.infer<typeof ListRowSchema>[]
  at: number
}

interface CharacterCache {
  model: NinjaCharacter
  etag: string | null
  /** The character as the endpoint sent it, to tell a real change from a re-read. */
  content: string
  /** Changes only when the character does: the publisher's "anything new?" stamp. */
  changedUtc: string
  at: number
  refreshMs: number
}

export function createCharacterEndpointSource(
  fetcher: EndpointFetch,
  getKey: () => Promise<string | null>,
  base: string = CHARACTER_ENDPOINT,
  now: () => number = Date.now,
): KeyedSource {
  let cachedFor: string | null = null
  let list: ListCache | null = null
  let characters = new Map<string, CharacterCache>()
  /** The character the publisher last asked for; re-read with each look at the list. */
  let followed: string | null = null

  /** Everything cached belongs to one key's account. */
  function useKey(key: string): void {
    if (cachedFor === key) return
    cachedFor = key
    list = null
    characters = new Map()
    followed = null
  }

  async function requireKey(): Promise<string> {
    const key = await getKey()
    if (!key) throw new SourceError(`Paste your ${NAME} key in Scalpel Stream settings.`, 'auth')
    useKey(key)
    return key
  }

  async function request(key: string, path: string, etag?: string | null): Promise<EndpointResponse> {
    const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: 'application/json' }
    if (etag) headers['If-None-Match'] = etag
    let res: EndpointResponse
    try {
      res = await fetcher(`${base}${path}`, headers)
    } catch (e) {
      throw new SourceError(`${NAME} unreachable: ${(e as Error).message}`, 'network')
    }
    if (res.status === 200 || (res.status === 304 && etag)) return res

    const body = ErrorSchema.safeParse(await res.json().catch(() => null))
    const code = body.success ? body.data.error.code : null
    if (res.status === 401) {
      throw new SourceError(
        `${NAME} doesn't recognise your key. Create a new one there and paste it in Scalpel Stream settings.`,
        'auth',
      )
    }
    if (res.status === 403) {
      throw new SourceError(`${NAME}'s connection to your Path of Exile account expired. Sign in there again.`, 'auth')
    }
    if (res.status === 404 && code === 'character_not_found') {
      throw new SourceError('That character is not on your Path of Exile account any more.', 'not-found')
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after'))
      throw new SourceError(
        `${NAME} asked Scalpel to slow down.`,
        'network',
        Number.isFinite(wait) && wait > 0 ? wait : null,
      )
    }
    throw new SourceError(`${NAME} answered ${res.status}`, 'network')
  }

  async function readJson(res: EndpointResponse, what: string): Promise<unknown> {
    try {
      return await res.json()
    } catch {
      throw new SourceError(`${NAME} ${what} format changed`, 'format')
    }
  }

  async function loadList(key: string): Promise<ListCache> {
    const parsed = ListSchema.safeParse(dropNulls(await readJson(await request(key, '/v1/poe2/characters'), 'list')))
    if (!parsed.success) throw new SourceError(`${NAME} list format changed`, 'format')
    const rows = parsed.data.characters.flatMap((row) => {
      const r = ListRowSchema.safeParse(row)
      return r.success ? [r.data] : []
    })
    const account = parsed.data.account ? normalizePoeAccount(parsed.data.account) : null
    return { account, fetchedUtc: parsed.data.fetchedUtc, rows, at: now() }
  }

  async function currentList(key: string): Promise<ListCache> {
    if (!list || now() - list.at >= LIST_REFRESH_MS) list = await loadList(key)
    return list
  }

  /** The cached character, re-read once it is older than the refresh interval. */
  async function character(key: string, name: string, fallbackAccount: string): Promise<CharacterCache> {
    const hit = characters.get(name)
    if (hit && now() - hit.at < hit.refreshMs) return hit

    let res: EndpointResponse
    try {
      res = await request(key, `/v1/poe2/characters/${enc(name)}`, hit?.etag)
    } catch (e) {
      // Deleted or renamed since the list was read: the next look re-reads the list.
      if (e instanceof SourceError && e.kind === 'not-found') {
        list = null
        characters.delete(name)
      }
      throw e
    }
    if (res.status === 304 && hit) {
      // Confirmed current as of now.
      hit.at = now()
      hit.model = { ...hit.model, updatedUtc: new Date(now()).toISOString() }
      return hit
    }

    const parsed = parseGggCharacterResponse(await readJson(res, 'character'))
    if (!parsed) throw new SourceError(`${NAME} character format changed`, 'format')
    const content = JSON.stringify(parsed.character)
    const next: CharacterCache = {
      model: gggToNinjaCharacter(parsed, list?.account ?? fallbackAccount),
      etag: res.headers.get('etag'),
      content,
      // A first read keeps the stamp the list handed out for it, so the publisher
      // doesn't see a change right after publishing it.
      changedUtc: hit
        ? hit.content === content
          ? hit.changedUtc
          : parsed.fetchedUtc
        : (list?.fetchedUtc ?? parsed.fetchedUtc),
      at: now(),
      refreshMs: Math.max(CHARACTER_REFRESH_MS, (parsed.minRefreshSeconds ?? 0) * 1000),
    }
    characters.set(name, next)
    return next
  }

  return {
    kind: CHARACTER_ENDPOINT_KIND,

    refreshMs() {
      return (followed ? characters.get(followed)?.refreshMs : undefined) ?? CHARACTER_REFRESH_MS
    },

    async verify(key) {
      const fresh = await loadList(key)
      useKey(key)
      list = fresh
      return { account: fresh.account }
    },

    // Only poe.ninja ties a Twitch channel to an account; a key already names its own.
    async streamerAccount() {
      return null
    },

    async accountCharacters(account) {
      const key = await requireKey()
      const rows = await currentList(key)
      if (followed && rows.rows.some((r) => r.name === followed)) {
        try {
          await character(key, followed, account)
        } catch (e) {
          // The list just named it, so stop following rather than re-read the list again.
          if (!(e instanceof SourceError && e.kind === 'not-found')) throw e
          followed = null
          list = rows
        }
      }
      const owner = rows.account ?? account
      return rows.rows.map(
        (r): ProfileCharacter => ({
          account: owner,
          name: r.name,
          league: r.league ?? '',
          leagueUrl: '',
          level: r.level ?? null,
          className: r.class ? gggClassName(r.class) : null,
          updatedUtc: characters.get(r.name)?.changedUtc ?? rows.fetchedUtc,
          isCurrent: r.current === true,
          skills: [],
        }),
      )
    },

    async fetchCharacter(ref) {
      const key = await requireKey()
      followed = ref.name
      return (await character(key, ref.name, ref.account)).model
    },
  }
}
