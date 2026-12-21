import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { filterDirFromPicked, macGameDirs, onlineFiltersDir } from './mac-game-dirs'

let home: string
let install: string
const make = (...parts: string[]): string => {
  const dir = join(...parts)
  mkdirSync(dir, { recursive: true })
  return dir
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'scalpel-mac-'))
  install = join(home, 'Library', 'Application Support', 'Steam', 'steamapps', 'common', 'Path of Exile')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('finds filters and config inside the Mac install', () => {
  const filters = make(install, 'Preferences', 'ItemFilters')
  expect(macGameDirs(1, 'darwin', home)).toEqual({
    filters,
    config: join(install, 'Preferences', 'production_Config.ini'),
  })
})

it('reports nothing for a game that is not installed, or off macOS', () => {
  make(install, 'Preferences', 'ItemFilters')
  expect(macGameDirs(2, 'darwin', home)).toBeNull()
  expect(macGameDirs(1, 'win32', home)).toBeNull()
})

it('pairs the Mac filter folder with its online filters, both ways', () => {
  const filters = make(install, 'Preferences', 'ItemFilters')
  expect(onlineFiltersDir(filters)).toBeNull()
  const online = make(install, 'Cache', 'OnlineFilters')
  expect(onlineFiltersDir(filters)).toBe(online)
  expect(filterDirFromPicked(online)).toBe(filters)
})

it('keeps the nested OnlineFilters layout of the other clients', () => {
  const online = make(home, 'My Games', 'Path of Exile', 'OnlineFilters')
  const filters = join(home, 'My Games', 'Path of Exile')
  expect(onlineFiltersDir(filters)).toBe(online)
  expect(filterDirFromPicked(online)).toBe(filters)
  expect(filterDirFromPicked(filters)).toBe(filters)
})
