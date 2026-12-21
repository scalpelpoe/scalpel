import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { GameVariant } from '@shared/types'
import { macInstallDirs } from './client-log/path-resolver'

export interface MacGameDirs {
  /** Local `.filter` files. */
  filters: string
  config: string
}

/** Where the native Mac client keeps user files: `Preferences` and `Cache`
 *  inside its own install, not Documents. Null off macOS, or when no install
 *  has been run yet. */
export function macGameDirs(
  version: GameVariant,
  os: NodeJS.Platform = process.platform,
  home: string = homedir(),
): MacGameDirs | null {
  if (os !== 'darwin') return null
  const install = macInstallDirs(home, version).find((dir) => existsSync(join(dir, 'Preferences', 'ItemFilters')))
  if (!install) return null
  const preferences = join(install, 'Preferences')
  return {
    filters: join(preferences, 'ItemFilters'),
    config: join(preferences, version === 2 ? 'poe2_production_Config.ini' : 'production_Config.ini'),
  }
}

/** The folder of synced online filters that goes with a filter folder, or null.
 *  A subfolder of it on Windows and Linux; on macOS the client keeps
 *  `Preferences/ItemFilters` and `Cache/OnlineFilters` apart. */
export function onlineFiltersDir(filterDir: string): string | null {
  const nested = readdirSync(filterDir).find((f) => f.toLowerCase() === 'onlinefilters')
  if (nested) return join(filterDir, nested)
  if (basename(filterDir) !== 'ItemFilters' || basename(dirname(filterDir)) !== 'Preferences') return null
  const cached = join(filterDir, '..', '..', 'Cache', 'OnlineFilters')
  return existsSync(cached) ? cached : null
}

/** The filter folder a picked OnlineFilters folder belongs to; other folders
 *  are returned unchanged. */
export function filterDirFromPicked(dir: string): string {
  if (basename(dir).toLowerCase() !== 'onlinefilters') return dir
  const macFilters = join(dir, '..', '..', 'Preferences', 'ItemFilters')
  if (basename(dirname(dir)) === 'Cache' && existsSync(macFilters)) return macFilters
  return dirname(dir)
}
