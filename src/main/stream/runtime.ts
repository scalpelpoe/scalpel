import type { PairingCodeResponse, PriceCheck, ProfileStatus, StreamSnapshot } from '@scalpel/stream-contract'
import { platform } from '@scalpel/platform'
import {
  DEFAULT_STREAM_SETTINGS,
  type StreamCharacterOption,
  type StreamOverview,
  type StreamSettings,
  type StreamSettingsPatch,
} from '@shared/contracts/stream'
import bundledPoe2Icons from '@scalpel/item-data/poe2.json'
import type { StreamTierDataset } from '@shared/data/tiers/types'
import { POE_SIDEBAR_RATIO } from '@shared/poe-geometry'
import type { AppSettings, PoeItem } from '@shared/types'
import path from 'node:path'
import { app, net } from 'electron'
import type Store from 'electron-store'
import { desktop } from '../desktop'
import { isGameAttached, onGameAttachedChange } from '../game-presence'
import { getPoeVersion } from '../game-state'
import { getTierData } from '../tier-data'
import { loadIconCache } from '../trade/icon-cache'
import { parseItemText } from '../trade/clipboard'
import { lookupUniquePriceForBase } from '../trade/prices'
import { ensureStatsLoaded } from '../trade/stat-matcher'
import { getStatsFetched } from '../trade/stat-matcher/stats-cache'
import { getProfileBackedSetting } from '../profiles/profile-settings'
import { type ApiFetch, createStreamClient, STREAM_API, StreamApiError } from './client'
import { captureTarget, snapshotItemFromClipboard } from './clipboard-item'
import { buildLocalSnapshot, createLocalGearStore } from './local-gear'
import { enrichCharacter, toSnapshotPrice } from './enrich'
import { createStatsGate } from './stats-gate'
import { normalizeCharacter } from './normalize'
import { ninjaItemText } from './ninja-item-text'
import { debugWarn } from './debug-warn'
import { buildPriceCheck, priceCheckLeague } from './price-query'
import { normalizeBuildGuideUrl } from './links'
import { streamTheme, watchThemeChanges } from './theme'
import { createPublisher, PATCH_TTL_MS, type Publisher } from './publisher'
import { normalizePoeAccount } from '@shared/poe-account'
import type { NinjaItemData } from './sources/ninja-types'
import {
  CHARACTER_ENDPOINT,
  CHARACTER_KEY_URL,
  createCharacterEndpointSource,
  type EndpointFetch,
} from './sources/character-endpoint'
import { createPoeNinjaSource, type SourceFetch } from './sources/poe-ninja'
import {
  clearCharacterKey,
  clearStreamToken,
  loadCharacterKey,
  loadStreamToken,
  saveCharacterKey,
  saveStreamToken,
} from './token-store'

/** Public viewer site (the stream-viewer web build). */
export const STREAM_LIVE_BASE = 'https://live.scalpel.fourth.party'

// Dev overrides so the whole loop can run against `wrangler dev` and a local viewer.
import { patchVisibility } from './visibility'
const API_BASE = process.env.SCALPEL_STREAM_API || STREAM_API
const LIVE_BASE = process.env.SCALPEL_STREAM_LIVE || STREAM_LIVE_BASE
const CHARACTERS_BASE = process.env.SCALPEL_STREAM_CHARACTERS || CHARACTER_ENDPOINT
const USER_AGENT = 'Scalpel-Stream'
const PROFILE_CACHE_MS = 60_000
const bundledIcons = bundledPoe2Icons as Record<string, string>
/** Card-badge coverage the price-check dataset leaves out. Bundled only (no remote
 *  refresh) and main-process only, like the PoE2 TierDataset it complements. Loaded
 *  lazily (tier-data.ts pattern); builds before it resolves just skip it. */
let streamTiers: StreamTierDataset | null = null
function loadStreamTiers(): void {
  if (streamTiers) return
  import('@shared/data/tiers/stream-tiers-poe2.json')
    .then((m) => {
      streamTiers = m.default as unknown as StreamTierDataset
    })
    .catch((e) => debugWarn('stream tier data failed to load:', (e as Error).message))
}

export type { StreamSettingsPatch }

export interface StreamRuntime {
  publisher: Publisher
  getOverview(): Promise<StreamOverview>
  enable(): Promise<StreamOverview>
  disable(): Promise<StreamOverview>
  deleteProfile(): Promise<StreamOverview>
  pairingCode(): Promise<PairingCodeResponse>
  updateSettings(patch: StreamSettingsPatch): Promise<StreamOverview>
  pushNow(): Promise<StreamOverview>
  listCharacters(): Promise<StreamCharacterOption[]>
  /** "Update Stream Slot" macro: copy the hovered equipped item and show it in its slot now. */
  patchFromHoveredItem(capture: () => Promise<PoeItem | null>): Promise<void>
  /** Forget the hotkey-captured gear of the published character. */
  clearCapturedGear(): Promise<StreamOverview>
  /** Store the streamer's character-data key after checking it works; null or empty removes it. */
  setCharacterKey(key: string | null): Promise<StreamOverview>
}

/** Price checks need the trade stats. Both publish paths are gated on them without
 *  awaiting: when they aren't loaded the item ships without a price check, a load
 *  starts, and the stream is force-republished once it finishes. */
let statsReady: () => boolean = () => false

/** Run a price-check builder; any failure means "no price check", never a failed publish. */
function safePriceCheck(build: () => PriceCheck | null): PriceCheck | null {
  try {
    return statsReady() ? build() : null
  } catch (e) {
    debugWarn('price check failed:', (e as Error).message)
    return null
  }
}

function ninjaPriceCheck(league: string): (raw: NinjaItemData) => PriceCheck | null {
  return (raw) =>
    safePriceCheck(() => {
      const text = ninjaItemText(raw)
      const parsed = text ? parseItemText(text) : null
      return parsed ? buildPriceCheck(parsed, league) : null
    })
}

export function createStreamRuntime(
  store: Store<AppSettings>,
  onOverview: (overview: StreamOverview) => void,
): StreamRuntime {
  const sourceFetch: SourceFetch = (url, init) =>
    net.fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*' }, signal: init?.signal })
  const apiFetch: ApiFetch = (url, init) =>
    net.fetch(url, { method: init.method, headers: { ...init.headers, 'User-Agent': USER_AGENT }, body: init.body })

  // The key is the streamer's credential: never cached to disk by the network stack.
  const endpointFetch: EndpointFetch = (url, headers) =>
    net.fetch(url, {
      headers: { ...headers, 'User-Agent': `${USER_AGENT}/${app.getVersion()}` },
      cache: 'no-store',
    })

  loadStreamTiers()
  const source = createPoeNinjaSource(sourceFetch)
  /** undefined until the key file has been read once. */
  let characterKey: string | null | undefined
  const getCharacterKey = async (): Promise<string | null> => {
    if (characterKey === undefined) characterKey = await loadCharacterKey()
    return characterKey
  }
  const keyed = createCharacterEndpointSource(endpointFetch, getCharacterKey, CHARACTERS_BASE)
  const client = createStreamClient(apiFetch, API_BASE)
  const localGear = createLocalGearStore(path.join(app.getPath('userData'), 'stream-gear.json'))
  const theme = (): StreamSnapshot['theme'] =>
    streamTheme({ themeId: store.get('themeId'), customThemePalette: store.get('customThemePalette') })

  let profile: { value: ProfileStatus | null; error: string | null; at: number } = { value: null, error: null, at: 0 }

  const getSettings = (): StreamSettings => ({ ...DEFAULT_STREAM_SETTINGS, ...(store.get('stream') ?? {}) })
  const saveSettings = (next: StreamSettings): void => store.set('stream', next)

  function overviewNow(): StreamOverview {
    // Twitch-linked streamers get a readable URL; everyone else shares the profile-id link.
    const slug = profile.value?.slug ?? null
    const { profileId } = getSettings()
    const publicUrl = slug
      ? `${LIVE_BASE}/${encodeURIComponent(slug)}`
      : profileId
        ? `${LIVE_BASE}/p/${encodeURIComponent(profileId)}`
        : null
    return {
      settings: getSettings(),
      publisher: publisher.getStatus(),
      characterKeySet: !!characterKey,
      characterKeyUrl: CHARACTER_KEY_URL,
      profile: profile.value,
      profileError: profile.error,
      publicUrl,
      obsUrl: publicUrl ? `${publicUrl}/obs` : null,
    }
  }

  const publisher = createPublisher({
    source,
    keyedSource: async () => ((await getCharacterKey()) ? keyed : null),
    client,
    build: (raw, hideCharacterName, sourceKind) => {
      const normalized = normalizeCharacter(raw, { now: new Date(), hideCharacterName, sourceKind })
      // Tier data and prices are loaded for the game Scalpel is attached to; a
      // forced push from PoE1 mode skips enrichment rather than mixing games.
      const poe2 = getPoeVersion() === 2
      enrichCharacter(normalized, {
        tierData: poe2 ? getTierData() : null,
        streamTierData: poe2 ? streamTiers : null,
        uniquePrice: poe2 ? lookupUniquePriceForBase : () => undefined,
        priceCheck: poe2
          ? ninjaPriceCheck(
              priceCheckLeague(getProfileBackedSetting(store, 'league'), normalized.snapshot.character.league),
            )
          : undefined,
      })
      return { snapshot: { ...normalized.snapshot, theme: theme() }, warnings: normalized.warnings }
    },
    localGear,
    buildLocal: (who, gear, hideCharacterName) => ({
      ...buildLocalSnapshot(who, gear, { now: new Date(), hideCharacterName, recentMs: PATCH_TTL_MS }),
      theme: theme(),
    }),
    getPrefs: getSettings,
    getToken: loadStreamToken,
    isGameActive: () => isGameAttached() && getPoeVersion() === 2,
    onStatus: () => onOverview(overviewNow()),
  })
  statsReady = createStatsGate({
    isLoaded: getStatsFetched,
    load: ensureStatsLoaded,
    onLoaded: () => void publisher.pushNow().catch(() => {}),
  })
  onGameAttachedChange(() => publisher.refresh())
  // A theme change reaches viewers on the next push; debounced so a colour drag sends one.
  watchThemeChanges(
    store,
    () => void publisher.pushNow().catch(() => {}),
    1000,
    () => getSettings().enabled,
  )

  async function requireIdentity(): Promise<{ profileId: string; token: string }> {
    const { profileId } = getSettings()
    const token = await loadStreamToken()
    if (!profileId || !token) throw new Error('Enable Scalpel Stream first.')
    return { profileId, token }
  }

  async function refreshProfile(force = false): Promise<void> {
    if (!force && Date.now() - profile.at < PROFILE_CACHE_MS) return
    const { profileId } = getSettings()
    const token = await loadStreamToken()
    if (!profileId || !token) {
      profile = { value: null, error: null, at: Date.now() }
      return
    }
    try {
      profile = { value: await client.getProfile(profileId, token), error: null, at: Date.now() }
    } catch (e) {
      profile = { value: profile.value, error: (e as Error).message, at: Date.now() }
    }
  }

  /** A streamer whose linked Twitch channel poe.ninja lists doesn't have to type the
   *  account: the streamer search names it. Runs in the background and re-broadcasts. */
  let autofilling = false
  async function autofillAccount(): Promise<void> {
    const login = profile.value?.twitch?.login
    if (autofilling || !login || getSettings().poeAccount) return
    autofilling = true
    try {
      const account = await source.streamerAccount(login)
      if (!account || getSettings().poeAccount) return
      saveSettings({ ...getSettings(), poeAccount: account, pinnedCharacter: null })
      publisher.refresh()
      onOverview(overviewNow())
    } catch (e) {
      debugWarn('account autofill failed:', (e as Error).message)
    } finally {
      autofilling = false
    }
  }

  /** The key names its own account: the account setting follows it, and a pin on
   *  another account's character goes. */
  function adoptAccount(account: string | null): void {
    const current = getSettings()
    if (!account || account === current.poeAccount) return
    saveSettings({ ...current, poeAccount: account, pinnedCharacter: null })
  }

  async function fresh(): Promise<StreamOverview> {
    await getCharacterKey()
    await refreshProfile(true)
    void autofillAccount()
    const overview = overviewNow()
    onOverview(overview)
    return overview
  }

  /** Server-side settings are best effort: publishing works without them. */
  async function patchServer(patch: { hideCharacterName: boolean }): Promise<void> {
    try {
      const { profileId, token } = await requireIdentity()
      profile = { value: await client.patchProfile(profileId, token, patch), error: null, at: Date.now() }
    } catch (e) {
      profile = { ...profile, error: (e as Error).message }
    }
  }

  return {
    publisher,

    async getOverview() {
      await getCharacterKey()
      await refreshProfile()
      void autofillAccount()
      return overviewNow()
    },

    async enable() {
      const settings = getSettings()
      let token = await loadStreamToken()
      if (!settings.profileId || !token) {
        const created = await client.createProfile()
        await saveStreamToken(created.publishToken)
        token = created.publishToken
        settings.profileId = created.profileId
      }
      // Keep a new profile's id even if going live fails, so the next try reuses it.
      saveSettings(settings)
      const status = await patchVisibility(
        client,
        { profileId: settings.profileId, token },
        { state: 'live', hideCharacterName: settings.hideCharacterName },
      )
      if (status) profile = { value: status, error: null, at: Date.now() }
      saveSettings({ ...getSettings(), enabled: true })
      void publisher.pushNow()
      return fresh()
    },

    async disable() {
      const { profileId } = getSettings()
      const token = await loadStreamToken()
      if (profileId && token) {
        const status = await patchVisibility(client, { profileId, token }, { state: 'hidden' })
        if (status) profile = { value: status, error: null, at: Date.now() }
      }
      saveSettings({ ...getSettings(), enabled: false })
      publisher.refresh()
      return fresh()
    },

    async deleteProfile() {
      const settings = getSettings()
      const token = await loadStreamToken()
      if (settings.profileId && token) {
        try {
          await client.deleteProfile(settings.profileId, token)
        } catch (e) {
          // Already gone server-side is fine; anything else means the viewer data may linger.
          if (!(e instanceof StreamApiError && (e.status === 404 || e.status === 401))) throw e
        }
      }
      await clearStreamToken()
      await clearCharacterKey()
      characterKey = null
      saveSettings({ ...DEFAULT_STREAM_SETTINGS, poeAccount: settings.poeAccount })
      publisher.refresh()
      return fresh()
    },

    async pairingCode() {
      const { profileId, token } = await requireIdentity()
      return client.pairingCode(profileId, token)
    },

    async updateSettings(patch) {
      const current = getSettings()
      const next: StreamSettings = { ...current }
      if (patch.poeAccount !== undefined) {
        next.poeAccount = normalizePoeAccount(patch.poeAccount)
        // A pin names a character on the old account.
        if (next.poeAccount !== current.poeAccount) next.pinnedCharacter = null
      }
      if (patch.pinnedCharacter !== undefined) next.pinnedCharacter = patch.pinnedCharacter
      if (patch.hideCharacterName !== undefined) next.hideCharacterName = patch.hideCharacterName
      if (patch.linkItemFilters !== undefined) next.linkItemFilters = patch.linkItemFilters
      if (patch.buildGuideUrl !== undefined) next.buildGuideUrl = normalizeBuildGuideUrl(patch.buildGuideUrl)
      saveSettings(next)
      if (next.profileId && next.hideCharacterName !== current.hideCharacterName) {
        await patchServer({ hideCharacterName: next.hideCharacterName })
      }
      publisher.refresh()
      return fresh()
    },

    async pushNow() {
      await publisher.pushNow()
      return fresh()
    },

    async listCharacters() {
      const account = getSettings().poeAccount
      const hasKey = !!(await getCharacterKey())
      if (!account && !hasKey) return []
      const rows = await (hasKey ? keyed : source).accountCharacters(account)
      return rows.map((r) => ({ account: r.account, name: r.name, league: r.league, level: r.level }))
    },

    async patchFromHoveredItem(capture) {
      if (getPoeVersion() !== 2 || !getSettings().enabled) return
      const base = publisher.currentSnapshot()
      if (!base) {
        debugWarn('slot patch skipped: nothing published yet')
        return
      }
      const item = await capture()
      if (!item) return

      const refreshedCursor = await platform().cursor.refreshPoint?.()
      const cursor = refreshedCursor ?? desktop.getCursorScreenPoint()
      const game = desktop.getGameBounds()
      const target = captureTarget(
        item,
        cursor?.x ?? null,
        game ?? null,
        POE_SIDEBAR_RATIO,
        base.character.activeWeaponSet,
      )
      if (!target) {
        debugWarn(`slot patch skipped: ${item.itemClass} isn't worn gear`)
        return
      }
      const league = priceCheckLeague(getProfileBackedSetting(store, 'league'), base.character.league)
      const patched = snapshotItemFromClipboard(item, {
        priceCheck: (i) => safePriceCheck(() => buildPriceCheck(i, league)),
        iconFor: (name, baseType) => {
          const runtime = loadIconCache(2)
          return bundledIcons[name] ?? bundledIcons[baseType] ?? runtime[name] ?? runtime[baseType]
        },
        price: (i) => (i.name ? toSnapshotPrice(lookupUniquePriceForBase(i.name, i.baseType)) : null),
      })
      if (!patched) {
        debugWarn(`slot patch skipped: no item art for ${item.baseType}`)
        return
      }
      try {
        await publisher.capture(target, { item: patched, itemClass: item.itemClass })
      } catch (e) {
        debugWarn('slot patch failed:', (e as Error).message)
      }
    },

    async clearCapturedGear() {
      await publisher.clearCaptured()
      return fresh()
    },

    async setCharacterKey(key) {
      const next = key?.trim() ?? ''
      if (next) {
        // A key that can't list characters is refused here, before it replaces a working one.
        const { account } = await keyed.verify(next)
        await saveCharacterKey(next)
        characterKey = next
        adoptAccount(account)
      } else {
        await clearCharacterKey()
        characterKey = null
      }
      void publisher.pushNow().catch(() => {})
      return fresh()
    },
  }
}
