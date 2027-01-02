import type { Game, TradeType } from '../site/location'

export interface BookmarkFolder {
  id: string
  title: string
  game: Game
  icon: string | null
  archivedAt: string | null
  order: number
  /** The folder it is in. Read it with `folderTree`: that folder can be gone. Version 0.2.0 and older show it as a folder of its own. */
  parentId?: string | null
}

export interface BookmarkTrade {
  id: string
  folderId: string
  title: string
  game: Game
  type: TradeType
  slug: string
  query: unknown | null
  league: string | null
  completedAt: string | null
  order: number
}
