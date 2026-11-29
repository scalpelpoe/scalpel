import { writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type Store from 'electron-store'
import { getGameFeatures } from '@shared/game-features'
import { currentTradeLeague } from '@shared/leagues'
import type { AppSettings, PoeProfile, GameVariant, LegacyAppSettings } from '@shared/types'

/** Reads the league list the last refresh cached for a game, so a new profile
 *  can start on the league that is actually running. */
export type LeagueListReader = (variant: GameVariant) => readonly string[] | undefined

let _instance: ProfileStore | null = null

export function getProfileStore(): ProfileStore {
  if (!_instance) throw new Error('ProfileStore not initialized')
  return _instance
}

export function initProfileStore(userDataPath: string, readLeagues?: LeagueListReader): ProfileStore {
  _instance = new ProfileStore(userDataPath, readLeagues)
  return _instance
}

export class ProfileStore {
  private dir: string
  private readLeagues?: LeagueListReader

  constructor(userDataPath: string, readLeagues?: LeagueListReader) {
    this.dir = join(userDataPath, 'profiles')
    this.readLeagues = readLeagues
  }

  ensureDir(): void {
    if (!existsSync(this.dir)) {
      mkdirSync(this.dir, { recursive: true })
    }
  }

  private filePath(id: string): string {
    return join(this.dir, `${id.replace(/[\\/]/g, '_')}.json`)
  }

  private normalize(raw: Partial<PoeProfile>): PoeProfile | null {
    const variant = raw.gameVariant === 2 ? 2 : raw.gameVariant === 1 ? 1 : null
    if (!raw.id || !variant) return null
    const fallback = this.defaultValues(variant)
    const now = new Date().toISOString()
    return {
      schemaVersion: 1,
      id: raw.id,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : fallback.name,
      gameVariant: variant,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : now,
      filterDir: typeof raw.filterDir === 'string' ? raw.filterDir : '',
      filterPath: typeof raw.filterPath === 'string' ? raw.filterPath : '',
      // Empty string is valid: Private League mode clears the name until the
      // user types a custom league. Treating '' as missing snapped settings
      // back to the challenge-league default on every save.
      league: typeof raw.league === 'string' ? raw.league : fallback.league,
      tradePriceOption: raw.tradePriceOption ?? fallback.tradePriceOption,
      cheatSheets: raw.cheatSheets ?? fallback.cheatSheets,
      regexPresets: Array.isArray(raw.regexPresets) ? raw.regexPresets : [],
    }
  }

  /** The league a new profile starts on: the current softcore challenge league,
   *  read from the list the last refresh cached. Hardcoding the name here left
   *  every profile created after a league rotation stuck on the previous league
   *  -- the refresh only migrates profiles that already exist, so a profile born
   *  with a dead name kept it. The bundled list is the offline fallback. */
  private defaultLeague(variant: GameVariant): string {
    const cached = this.readLeagues?.(variant)
    const list = cached && cached.length > 0 ? cached : getGameFeatures(variant).leagues
    return currentTradeLeague(list) ?? ''
  }

  private defaultValues(
    variant: GameVariant,
  ): Pick<PoeProfile, 'name' | 'league' | 'tradePriceOption' | 'cheatSheets'> {
    const isPoe2 = variant === 2
    return {
      name: `Path of Exile ${isPoe2 ? '2' : '1'}`,
      league: this.defaultLeague(variant),
      tradePriceOption: isPoe2 ? 'exalted_divine' : 'chaos_divine',
      cheatSheets: { globalHotkey: '', categories: [], pinned: false },
    }
  }

  listProfiles(): PoeProfile[] {
    this.ensureDir()
    const profiles: PoeProfile[] = []
    try {
      for (const f of readdirSync(this.dir)) {
        if (!f.endsWith('.json')) continue
        try {
          const data = readFileSync(join(this.dir, f), 'utf-8')
          const profile = this.normalize(JSON.parse(data) as Partial<PoeProfile>)
          if (profile) {
            profiles.push(profile)
          }
        } catch {
          /* skip invalid files */
        }
      }
    } catch {
      /* dir may not exist yet */
    }
    return profiles.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  getProfile(id: string): PoeProfile | null {
    const path = this.filePath(id)
    try {
      if (!existsSync(path)) return null
      return this.normalize(JSON.parse(readFileSync(path, 'utf-8')) as Partial<PoeProfile>)
    } catch {
      return null
    }
  }

  saveProfile(profile: PoeProfile): void {
    this.ensureDir()
    const normalized = this.normalize(profile)
    if (!normalized) return
    // Write-then-rename so a crash mid-write can't leave a zeroed profile. An
    // unreadable active profile stranded the settings UI on Private League (#672).
    // The .tmp suffix keeps a stray temp file out of listProfiles' *.json scan.
    const path = this.filePath(normalized.id)
    const tmp = `${path}.tmp`
    writeFileSync(tmp, JSON.stringify(normalized, null, 2), 'utf-8')
    renameSync(tmp, path)
  }

  deleteProfile(id: string): void {
    try {
      unlinkSync(this.filePath(id))
    } catch {
      /* already gone */
    }
  }

  createDefault(variant: GameVariant): PoeProfile {
    const defaults = this.defaultValues(variant)
    const now = new Date().toISOString()
    return {
      schemaVersion: 1,
      id: randomUUID(),
      name: defaults.name,
      gameVariant: variant,
      createdAt: now,
      updatedAt: now,
      filterDir: '',
      filterPath: '',
      league: defaults.league,
      tradePriceOption: defaults.tradePriceOption,
      cheatSheets: defaults.cheatSheets,
      regexPresets: [],
    }
  }

  createProfile(input: { name: string; gameVariant: GameVariant; cloneFromId?: string }): PoeProfile {
    const source = input.cloneFromId ? this.getProfile(input.cloneFromId) : null
    if (input.cloneFromId && !source) throw new Error('Profile not found')
    const now = new Date().toISOString()
    const base = source ? (JSON.parse(JSON.stringify(source)) as PoeProfile) : this.createDefault(input.gameVariant)
    const profile: PoeProfile = {
      ...base,
      id: randomUUID(),
      name: input.name.trim() || (source ? `${source.name} copy` : base.name),
      createdAt: now,
      updatedAt: now,
    }
    profile.schemaVersion = 1
    profile.gameVariant = source?.gameVariant ?? input.gameVariant
    profile.createdAt = now
    profile.updatedAt = now
    this.saveProfile(profile)
    return profile
  }

  renameProfile(id: string, name: string): PoeProfile | null {
    const profile = this.getProfile(id)
    if (!profile) return null
    profile.name = name.trim() || profile.name
    profile.updatedAt = new Date().toISOString()
    this.saveProfile(profile)
    return profile
  }

  touchProfile(id: string): PoeProfile | null {
    const profile = this.getProfile(id)
    if (!profile) return null
    profile.updatedAt = new Date().toISOString()
    this.saveProfile(profile)
    return profile
  }

  /** Seed profiles from the legacy per-version mirror keys stored in electron-store.
   *  Returns the created profiles so the caller can pick the active one. */
  migrateFromLegacy(appStore: Store<AppSettings>): PoeProfile[] {
    const store = appStore as unknown as Store<AppSettings & LegacyAppSettings>
    const created: PoeProfile[] = []
    const hasPoe1Data =
      Boolean(store.get('filterPathPoe1') || store.get('filterDirPoe1')) || Boolean(store.get('filterPath'))
    const hasPoe2Data = Boolean(store.get('filterPathPoe2') || store.get('filterDirPoe2'))

    if (hasPoe1Data) {
      const poe1 = this.createDefault(1)

      poe1.filterPath = store.get('filterPathPoe1') || store.get('filterPath') || ''
      poe1.filterDir = store.get('filterDirPoe1') || store.get('filterDir') || ''
      poe1.league = store.get('leaguePoe1') ?? poe1.league
      poe1.tradePriceOption = store.get('tradePriceOptionPoe1') ?? poe1.tradePriceOption
      poe1.cheatSheets = store.get('cheatSheetsPoe1') ?? poe1.cheatSheets
      poe1.regexPresets = store.get('regexPresetsPoe1') ?? []
      this.saveProfile(poe1)
      created.push(poe1)
    }

    if (hasPoe2Data) {
      const poe2 = this.createDefault(2)

      poe2.filterPath = store.get('filterPathPoe2') ?? ''
      poe2.filterDir = store.get('filterDirPoe2') ?? ''
      poe2.league = store.get('leaguePoe2') ?? poe2.league
      poe2.tradePriceOption = store.get('tradePriceOptionPoe2') ?? poe2.tradePriceOption
      poe2.cheatSheets = store.get('cheatSheetsPoe2') ?? poe2.cheatSheets
      poe2.regexPresets = store.get('regexPresetsPoe2') ?? []
      this.saveProfile(poe2)
      created.push(poe2)
    }

    return created
  }
}
