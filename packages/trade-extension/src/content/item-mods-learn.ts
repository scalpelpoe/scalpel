/**
 * The page half of the item mod filter's corrections: the results that the site loads anyway go to the
 * background (src/background/corrections.ts), which remembers what the filter wrongly hides on them.
 * The page can forge all of it, and must never see an error from here.
 */
import type { LearnReply, LearnRequest } from '../background/corrections'
import { type ListingRecord, MAX_RECORDS, MAX_TEXT, toRecord } from '../mod-pools/listings'
import { apiGame, searchLeague, type TradeLocation } from '../site/location'
import { TAP_SOURCE } from '../tap/messages'

export interface ItemModsLearnDeps {
  /** The filter is in use, so the data file is worth loading and correcting. */
  active(): boolean
  /** Null off trade pages. */
  where(): Pick<TradeLocation, 'game' | 'league' | 'basePath'> | null
  send(m: LearnRequest): Promise<unknown>
  /** New corrections were stored. */
  learned(): void
}

/** A search that the site made. */
interface Search {
  id: string
  /** Null when its address doesn't say it. */
  league: string | null
  query: unknown
}

type Query = {
  filters?: { type_filters?: { disabled?: unknown; filters?: { category?: { option?: unknown } } } }
} | null

/** Not from the form: it can have changed since the search that these results belong to. */
function categoryOf(query: unknown): string | null {
  const group = (query as Query)?.filters?.type_filters
  // An unticked group stays in the query, but the search ignores it.
  const option = group?.disabled === true ? null : group?.filters?.category?.option
  return typeof option === 'string' && option.length <= MAX_TEXT ? option : null
}

/** The id of the search that the results at this address belong to. */
function searchIdOf(url: string): string | null {
  const at = url.indexOf('?')
  return at < 0 ? null : new URLSearchParams(url.slice(at)).get('query')
}

const isReply = (v: unknown): v is LearnReply => {
  const reply = v as Partial<Record<keyof LearnReply, unknown>> | null | undefined
  return typeof reply?.learned === 'number' && typeof reply.mods === 'number' && Array.isArray(reply.hidden)
}

/** Returns the stop function. */
export function startItemModsLearn(win: Window, deps: ItemModsLearnDeps): () => void {
  let stopped = false
  /** For the console line of a dev build. */
  let allMods = 0
  let allHidden = 0
  /** The last one, kept also while inactive: a backtick can come after it. */
  let search: Search | null = null

  const learn = async (url: unknown, result: unknown) => {
    if (typeof url !== 'string' || !Array.isArray(result) || !deps.active()) return
    const where = deps.where()
    // The site can have gone to the other game since it asked for these.
    if (!where || where.game !== apiGame(url.startsWith('/api/trade2/'), where)) return
    // Late results of an older search say nothing about this one's league and category.
    if (search && searchIdOf(url) !== search.id) return
    const league = search ? search.league : where.league
    const category = categoryOf(search?.query)
    if (league === null) return
    const records = result
      .slice(0, MAX_RECORDS)
      .map(toRecord)
      .filter((record): record is ListingRecord => record !== null)
    if (!records.length) return
    const reply = await deps.send({ type: 'itemModsLearn', game: where.game, league, category, records })
    if (stopped || !isReply(reply)) return
    if (import.meta.env.DEV) {
      const { mods, hidden } = reply
      allMods += mods
      allHidden += hidden.length
      // biome-ignore lint/suspicious/noConsole: a dev build only, to see what the filter gets wrong
      console.info(
        `[item-mods] ${records.length} items, ${mods} mods, ${hidden.length} hidden (all: ${allMods}, ${allHidden})`,
      )
      // biome-ignore lint/suspicious/noConsole: as above
      for (const { item, id } of hidden) console.info(`[item-mods] hidden on ${item}: ${id}`)
    }
    if (reply.learned > 0) deps.learned()
  }

  const onSearch = (url: unknown, request: unknown, response: unknown) => {
    const id = (response as { id?: unknown } | null | undefined)?.id
    if (typeof id !== 'string') return
    const league = typeof url === 'string' ? searchLeague(url) : null
    search = { id, league, query: (request as { query?: unknown } | null | undefined)?.query }
  }

  const onMessage = (event: MessageEvent) => {
    if (event.source !== win) return
    const data = event.data as Partial<Record<'source' | 'kind' | 'url' | 'request' | 'response', unknown>> | null
    if (data?.source !== TAP_SOURCE) return
    if (data.kind === 'search') onSearch(data.url, data.request, data.response)
    if (data.kind !== 'fetch') return
    const result = (data.response as { result?: unknown } | null | undefined)?.result
    // No background, or a forged result that can't be read: nothing is learned.
    void learn(data.url, result).catch(() => {})
  }

  win.addEventListener('message', onMessage)
  return () => {
    stopped = true
    win.removeEventListener('message', onMessage)
  }
}
