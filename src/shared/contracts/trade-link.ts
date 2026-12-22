import type { LinkGame, LiveListing } from '../trade-link/protocol'

/** One new result of a live search the user runs in the browser. */
export interface LiveHit extends LiveListing {
  /** `${game}:${id}`. The only thing a renderer sends back. */
  key: string
  game: LinkGame
  league: string
  slug: string
  receivedAt: number
  /** Follows the trade login: without one the action can't work. */
  loggedIn: boolean
}

export interface LiveHitsState {
  /** Newest first, at most 20. */
  hits: LiveHit[]
  /** Hits since the user last opened the list. */
  unseen: number
}

/** What one message from the browser put on cards. */
export interface LiveCardEvent {
  /** Newest first. */
  hits: LiveHit[]
  /** Results past those, which the browser didn't send. */
  more: number
}
