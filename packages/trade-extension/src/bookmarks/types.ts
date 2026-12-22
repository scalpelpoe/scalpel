import type { Game, TradeType } from '../site/location'

export interface BookmarkFolder {
  id: string
  title: string
  game: Game
  icon: string | null
  archivedAt: string | null
  order: number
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
