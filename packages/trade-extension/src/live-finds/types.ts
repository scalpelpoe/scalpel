import type { LinkGame, LiveListing } from '@shared/trade-link/protocol'

/** Listings found by this browser's live searches, newest first. Older ones are dropped beyond this. */
export const LIVE_FINDS_CAP = 50

/** A new listing of a live search, in any tab. Every open trade tab hears each change of the list: keep it small. */
export interface LiveFind
  extends Pick<LiveListing, 'id' | 'name' | 'baseType' | 'rarity' | 'art' | 'corrupted' | 'matched' | 'price'> {
  game: LinkGame
  /** The search's address, without /live. It says which site and realm, too. */
  url: string
  /** The tab that found it. */
  tabId: number
  foundAt: string
}

/** Page -> background: this page's live search found listings. */
export interface LiveFoundMessage {
  type: 'liveFound'
  game: LinkGame
  league: string
  slug: string
  /** The page's address. */
  url: string
  listings: LiveListing[]
}

/** Page -> background: take one find off the list, or all of them (null). */
export interface DropFindsMessage {
  type: 'liveDrop'
  id: string | null
}

/** Page -> background: go to the tab with this find. */
export interface ShowFindMessage {
  type: 'liveShow'
  id: string
}

/** Background -> page: scroll to this listing. */
export interface ShowListingMessage {
  type: 'showListing'
  id: string
}

const typeOf = (m: unknown): unknown => (typeof m === 'object' && m !== null ? (m as { type?: unknown }).type : null)
const idOf = (m: unknown): unknown => (m as { id?: unknown }).id

/** Only the type: `createLiveFinds` checks the rest. */
export const isLiveFound = (m: unknown): m is LiveFoundMessage => typeOf(m) === 'liveFound'
export const isDropFinds = (m: unknown): m is DropFindsMessage =>
  typeOf(m) === 'liveDrop' && (idOf(m) === null || typeof idOf(m) === 'string')
export const isShowFind = (m: unknown): m is ShowFindMessage => typeOf(m) === 'liveShow' && typeof idOf(m) === 'string'
export const isShowListing = (m: unknown): m is ShowListingMessage =>
  typeOf(m) === 'showListing' && typeof idOf(m) === 'string'
