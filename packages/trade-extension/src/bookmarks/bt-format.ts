// Import/export in Better Trading's backup format (MIT; behavior ported by intent) so its users can migrate.
import type { Game, TradeType } from '../site/location'
import type { BookmarkFolder, BookmarkTrade } from './types'

const SECTION_DELIMITER = '\n--------------------\n'
const LINE_DELIMITER = '\n'

export function encodeBase64(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

function normalizeBase64(s: string): string {
  const t = s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '')
  return t + '='.repeat((4 - (t.length % 4)) % 4)
}

/** UTF-8 decode (BT v2/v3, js-base64). */
export function decodeBase64(s: string): string {
  const bin = atob(normalizeBase64(s))
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export interface ParsedTrade {
  title: string
  game: Game
  type: TradeType
  slug: string
  query: unknown | null
  league: string | null
  completedAt: string | null
}

interface ParsedFolderExport {
  folder: Omit<BookmarkFolder, 'id' | 'order'>
  trades: ParsedTrade[]
  /** Trades in the payload that could not be read (bad loc, unknown type, empty slug). */
  skippedTrades: number
}

export type ParsedFolder = ParsedFolderExport & { archivedAt: string | null }

const gameOf = (v: unknown): Game => (v === '2' ? 'poe2' : 'poe1')

export function parseFolderExport(s: string): ParsedFolderExport | null {
  try {
    const str = s.trim()
    const version = str.startsWith('3:') ? 3 : str.startsWith('2:') ? 2 : 1
    // v1 has no prefix and is plain Latin-1 base64.
    const json = version >= 2 ? decodeBase64(str.slice(2)) : atob(normalizeBase64(str))
    const p = JSON.parse(json)
    if (!p || typeof p !== 'object' || typeof p.tit !== 'string' || !Array.isArray(p.trs)) return null

    const folderGame = version >= 3 ? gameOf(p.ver) : 'poe1'
    const trades: ParsedTrade[] = []
    let skippedTrades = 0
    for (const t of p.trs) {
      if (!t || typeof t.tit !== 'string' || typeof t.loc !== 'string') {
        skippedTrades++
        continue
      }
      const parts = t.loc.split(':')
      const [ver, type, slug] = version >= 3 ? parts : ['1', ...parts]
      if ((type !== 'search' && type !== 'exchange') || !slug) {
        skippedTrades++
        continue
      }
      trades.push({
        title: t.tit,
        game: gameOf(ver),
        type,
        slug,
        query: t.q === undefined ? null : t.q,
        league: null,
        completedAt: null,
      })
    }

    return {
      folder: { title: p.tit, game: folderGame, icon: typeof p.icn === 'string' ? p.icn : null, archivedAt: null },
      trades,
      skippedTrades,
    }
  } catch {
    return null
  }
}

export function parseBackup(s: string): {
  folders: ParsedFolder[]
  skipped: number
  skippedTrades: number
  error: string | null
} {
  const [active = '', archived = '', ...extra] = s.replace(/\r\n/g, '\n').split(SECTION_DELIMITER)
  const folders: ParsedFolder[] = []
  let skipped = 0
  let skippedTrades = 0
  const run = (section: string, archivedAt: string | null) => {
    for (const line of section.split(LINE_DELIMITER)) {
      if (!line.trim()) continue
      const parsed = parseFolderExport(line)
      if (parsed) {
        folders.push({ ...parsed, archivedAt })
        skippedTrades += parsed.skippedTrades
      } else skipped++
    }
  }
  run(active, null)
  run(archived, new Date().toISOString())
  // BT writes exactly two sections; anything beyond is unreadable, count it rather than lose it silently.
  for (const section of extra) {
    skipped += section.split(LINE_DELIMITER).filter((l) => l.trim()).length
  }
  const error =
    folders.length > 0
      ? null
      : skipped > 0
        ? `${skipped} ${skipped === 1 ? 'entry' : 'entries'} unreadable.`
        : 'No bookmark folders found in this backup.'
  return { folders, skipped, skippedTrades, error }
}

export function serializeFolderExport(folder: BookmarkFolder, trades: BookmarkTrade[]): string {
  const payload = {
    icn: folder.icon,
    tit: folder.title,
    ver: folder.game === 'poe2' ? '2' : '1',
    trs: trades.map((t) => ({
      tit: t.title,
      loc: `${t.game === 'poe2' ? '2' : '1'}:${t.type}:${t.slug}`,
      // Extra field: BT ignores unknown keys, we keep the stored query.
      ...(t.query != null ? { q: t.query } : {}),
    })),
  }
  return `3:${encodeBase64(JSON.stringify(payload))}`
}

export function serializeBackup(folders: BookmarkFolder[], tradesByFolder: Record<string, BookmarkTrade[]>): string {
  const active: string[] = []
  const archived: string[] = []
  for (const f of folders) {
    ;(f.archivedAt ? archived : active).push(serializeFolderExport(f, tradesByFolder[f.id] ?? []))
  }
  return [active.join(LINE_DELIMITER), archived.join(LINE_DELIMITER)].join(SECTION_DELIMITER)
}

/** Every folder (both games, archived included) with its trades, in saved order: the full backup text. */
export function serializeAll(data: { folders: BookmarkFolder[]; trades: BookmarkTrade[] }): string {
  const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order
  const tradesByFolder: Record<string, BookmarkTrade[]> = Object.create(null)
  for (const tr of data.trades) (tradesByFolder[tr.folderId] ??= []).push(tr)
  for (const list of Object.values(tradesByFolder)) list.sort(byOrder)
  return serializeBackup([...data.folders].sort(byOrder), tradesByFolder)
}
