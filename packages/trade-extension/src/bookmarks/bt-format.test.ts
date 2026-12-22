import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseBackup, parseFolderExport, serializeBackup, serializeFolderExport } from './bt-format'
import type { BookmarkFolder, BookmarkTrade } from './types'

const fx = (name: string) => readFileSync(new URL(`../../test/fixtures/backups/${name}`, import.meta.url), 'utf8')
const SECTION = '\n--------------------\n'

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')

describe('parseFolderExport', () => {
  it('parses v3 with poe2 trades and unicode title', () => {
    const r = parseFolderExport(fx('bt-folder-v3.txt'))
    expect(r?.folder).toEqual({ title: 'Lich gear ✓', game: 'poe2', icon: 'poe2-lich', archivedAt: null })
    expect(r?.trades).toEqual([
      { title: 'Helmet', game: 'poe2', type: 'search', slug: 'aBc123', query: null, league: null, completedAt: null },
      {
        title: 'Divine → Exalt',
        game: 'poe2',
        type: 'exchange',
        slug: 'Dawn/poe2-divine',
        query: null,
        league: null,
        completedAt: null,
      },
    ])
  })

  it('parses v2 (utf8, two-part loc, poe1)', () => {
    const s = `2:${b64(JSON.stringify({ icn: 'chaos', tit: 'Wörd', trs: [{ tit: 'Boots', loc: 'search:Xy9Zq' }] }))}`
    const r = parseFolderExport(s)
    expect(r?.folder).toMatchObject({ title: 'Wörd', game: 'poe1', icon: 'chaos' })
    expect(r?.trades[0]).toMatchObject({ title: 'Boots', game: 'poe1', type: 'search', slug: 'Xy9Zq' })
  })

  it('parses v1 (plain base64, no prefix)', () => {
    const s = Buffer.from(
      JSON.stringify({ icn: 'mirror', tit: 'Old', trs: [{ tit: 'Amulet', loc: 'exchange:Settlers/chaos' }] }),
      'latin1',
    ).toString('base64')
    const r = parseFolderExport(s)
    expect(r?.folder).toMatchObject({ title: 'Old', game: 'poe1', icon: 'mirror' })
    expect(r?.trades[0]).toMatchObject({ type: 'exchange', slug: 'Settlers/chaos' })
  })

  it('ignores unknown keys', () => {
    const r = parseFolderExport(fx('fork-extra-fields.txt'))
    expect(r?.folder.title).toBe('Fork folder')
    expect(r?.trades).toHaveLength(1)
  })

  it('returns null for garbage', () => {
    expect(parseFolderExport('nope!!')).toBeNull()
    expect(parseFolderExport('3:AAAA')).toBeNull()
    expect(parseFolderExport('')).toBeNull()
  })
})

describe('parseBackup', () => {
  it('parses a full backup with archived section', () => {
    const r = parseBackup(fx('bt-full-backup.txt'))
    expect(r.error).toBeNull()
    expect(r.skipped).toBe(0)
    expect(r.folders.map((f) => f.folder.title)).toEqual(['Lich gear ✓', 'Wörd upgrades', 'Old stuff'])
    expect(r.folders.map((f) => f.archivedAt === null)).toEqual([true, true, false])
    expect(r.folders[2].trades).toHaveLength(2)
  })

  it('returns an error for garbage', () => {
    const r = parseBackup(fx('garbage.txt'))
    expect(r.error).toBeTruthy()
    expect(r.folders).toEqual([])
  })

  it('skips corrupt lines and keeps the rest', () => {
    const good = fx('bt-folder-v3.txt')
    const r = parseBackup(`${good}\n3:%%%corrupt\n${good}${SECTION}`)
    expect(r.folders).toHaveLength(2)
    expect(r.skipped).toBe(1)
    expect(r.error).toBeNull()
  })

  it('parses an active-only backup with no delimiter', () => {
    const r = parseBackup(fx('bt-folder-v3.txt'))
    expect(r.folders).toHaveLength(1)
    expect(r.error).toBeNull()
  })

  it('parses the fork fixture', () => {
    expect(parseBackup(fx('fork-extra-fields.txt')).folders).toHaveLength(1)
  })

  it('errors on empty input', () => {
    expect(parseBackup('').error).toBeTruthy()
  })
})

const folder: BookmarkFolder = {
  id: 'f1',
  title: 'Wörd ✓',
  game: 'poe2',
  icon: 'poe2-lich',
  archivedAt: null,
  order: 0,
}
const trade = (over: Partial<BookmarkTrade> = {}): BookmarkTrade => ({
  id: 't1',
  folderId: 'f1',
  title: 'Ring ✓',
  game: 'poe2',
  type: 'search',
  slug: 'abc',
  query: { query: { status: { option: 'online' } } },
  league: null,
  completedAt: null,
  order: 0,
  ...over,
})

describe('serialize', () => {
  it('round-trips a folder with unicode title and q', () => {
    const s = serializeFolderExport(folder, [trade()])
    expect(s.startsWith('3:')).toBe(true)
    const payload = JSON.parse(Buffer.from(s.slice(2), 'base64').toString('utf8'))
    expect(payload).toMatchObject({ icn: 'poe2-lich', tit: 'Wörd ✓', ver: '2' })
    expect(payload.trs[0]).toMatchObject({ tit: 'Ring ✓', loc: '2:search:abc' })
    const r = parseFolderExport(s)
    expect(r?.folder).toEqual({ title: 'Wörd ✓', game: 'poe2', icon: 'poe2-lich', archivedAt: null })
    expect(r?.trades[0].title).toBe('Ring ✓')
    expect(r?.trades[0].query).toEqual({ query: { status: { option: 'online' } } })
  })

  it('serializeBackup round-trips active and archived', () => {
    const arch: BookmarkFolder = { ...folder, id: 'f2', title: 'Old', archivedAt: '2026-01-01T00:00:00.000Z' }
    const s = serializeBackup([folder, arch], { f1: [trade()], f2: [trade({ folderId: 'f2', query: null })] })
    expect(s).toContain(SECTION)
    const r = parseBackup(s)
    expect(r.skipped).toBe(0)
    expect(r.folders.map((f) => f.folder.title)).toEqual(['Wörd ✓', 'Old'])
    expect(r.folders[1].archivedAt).not.toBeNull()
  })
})

describe('skip accounting and edge cases', () => {
  const enc = (o: unknown, v = '3') => `${v}:${b64(JSON.stringify(o))}`
  const good = () => fx('bt-folder-v3.txt')

  it('counts trades dropped for a bad loc', () => {
    const s = enc({
      icn: 'chaos',
      tit: 'F',
      ver: '1',
      trs: [
        { tit: 'ok', loc: '1:search:abc' },
        { tit: 'bad type', loc: '1:weird:abc' },
        { tit: 'no slug', loc: '1:search:' },
        { tit: 5, loc: '1:search:x' },
      ],
    })
    const r = parseFolderExport(s)
    expect(r?.trades).toHaveLength(1)
    expect(r?.skippedTrades).toBe(3)
    expect(parseBackup(s).skippedTrades).toBe(3)
  })

  it('reports an all-trades-dropped folder via skippedTrades', () => {
    const r = parseBackup(enc({ icn: null, tit: 'F', ver: '1', trs: [{ tit: 'a', loc: 'junk' }] }))
    expect(r.folders[0].trades).toEqual([])
    expect(r.skippedTrades).toBe(1)
  })

  it('treats a truncated payload as unreadable', () => {
    const r = parseBackup(good().slice(0, 40))
    expect(r.folders).toEqual([])
    expect(r.skipped).toBe(1)
    expect(r.error).toBe('1 entry unreadable.')
  })

  it('accepts an empty archived section', () => {
    const r = parseBackup(`${good()}${SECTION}`)
    expect(r.folders).toHaveLength(1)
    expect(r.error).toBeNull()
  })

  it('accepts an empty active section followed by archived folders', () => {
    const r = parseBackup(`${SECTION}${good()}`)
    expect(r.folders).toHaveLength(1)
    expect(r.folders[0].archivedAt).not.toBeNull()
    expect(r.error).toBeNull()
  })

  it('counts extra sections as skipped instead of losing them', () => {
    const r = parseBackup(`${good()}${SECTION}${good()}${SECTION}${good()}\n${good()}`)
    expect(r.folders).toHaveLength(2)
    expect(r.skipped).toBe(2)
  })

  it('round-trips a poe1 v3 export', () => {
    const f: BookmarkFolder = { ...folder, game: 'poe1', icon: 'chaos' }
    const s = serializeFolderExport(f, [trade({ game: 'poe1', query: null })])
    expect(JSON.parse(Buffer.from(s.slice(2), 'base64').toString('utf8')).ver).toBe('1')
    const r = parseFolderExport(s)
    expect(r?.folder.game).toBe('poe1')
    expect(r?.trades[0]).toMatchObject({ game: 'poe1', slug: 'abc', query: null })
  })
})
