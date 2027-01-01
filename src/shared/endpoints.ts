//All external URLs that Scalpel connects to.

/** Path of Exile website (login, trade search pages) */
export const POE_WEBSITE = 'https://www.pathofexile.com'

/** PoE2 browser trade pages use pathofexile2.com, while API calls stay on
 *  the legacy /api/trade2 endpoints to preserve the existing login flow. */
export function getTradeUrls(version: 1 | 2): {
  search: (league: string) => string
  exchange: (league: string) => string
  fetch: (ids: string, queryId: string) => string
  /** Travel to Hideout / Direct Whisper: POST a listing's token. */
  whisper: string
  stats: string
  leagues: string
  webSearch: (league: string, queryId: string) => string
  webExchange: (league: string, queryId: string) => string
} {
  const prefix = version === 2 ? 'trade2' : 'trade'
  const webRealm = version === 2 ? 'poe2/' : ''
  const apiBase = `${POE_WEBSITE}/api/${prefix}`
  const webBase = version === 2 ? 'https://pathofexile2.com/trade' : `${POE_WEBSITE}/trade`
  const enc = encodeURIComponent
  return {
    search: (l) => `${apiBase}/search/${enc(l)}`,
    exchange: (l) => `${apiBase}/exchange/${enc(l)}`,
    fetch: (ids, qid) => `${apiBase}/fetch/${ids}?query=${qid}`,
    whisper: `${apiBase}/whisper`,
    stats: `${apiBase}/data/stats`,
    leagues: `${apiBase}/data/leagues`,
    webSearch: (l, id) => `${webBase}/search/${webRealm}${enc(l)}/${id}`,
    webExchange: (l, id) => `${webBase}/exchange/${webRealm}${enc(l)}/${id}`,
  }
}

/** Path of Exile CDN for item artwork */
export const POE_CDN = 'https://web.poecdn.com'

/** poe.ninja economy API for PoE1 item prices (dense overview, all types in one call) */
export const POE_NINJA_API = 'https://poe.ninja/poe1/api/economy/current/dense/overviews'

/** poe.ninja economy API for PoE2 currency prices. Different shape from PoE1:
 *  no dense/overviews endpoint exists, so we hit the currency exchange overview and
 *  convert primary-currency values (divine-denominated) into chaos-equivalents via
 *  the returned rates. Non-currency categories aren't covered here. */
export const POE_NINJA_POE2_EXCHANGE = 'https://poe.ninja/poe2/api/economy/exchange/current/overview'

/** Exiled Exchange 2's CDN-cached aggregator for PoE2 ninja data. Returns all
 *  13 economy categories in one response (vs 13 parallel calls direct to ninja).
 *  League slug is one of: league | leaguehc | standard | standardhc. Generously
 *  hosted by Keith Van (@kvan7), creator of Exiled Exchange 2 -- treat as a
 *  best-effort path with the direct-ninja path retained as fallback. */
export const POE2_NINJA_PROXY = 'https://api.exiledexchange2.dev/proxy'

/** poe.ninja PoE1 stash overview. The only current endpoint that returns
 *  `listingCount`, which the Beasts regex tab needs to drop price-fixed
 *  listings: the dense feed's top beast entries are routinely 100k+ chaos on
 *  fewer than 5 listings, and one of those would eat the entire 100-character
 *  menagerie budget. Append `?league=<league>&type=Beast`. */
export const POE_NINJA_STASH_OVERVIEW = 'https://poe.ninja/poe1/api/economy/stash/current/item/overview'

/** poe.ninja PoE1 per-line price history for one stash-overview line. Append
 *  `?league=<league>&type=<ninjaType>&id=<numeric line id>` -- the id is the
 *  overview line's `id`, not its `detailsId` slug (`itemId=` 404s). Returns a
 *  bare array of `{ count, value, daysAgo }`, value in chaos, whole league. */
export const POE_NINJA_STASH_HISTORY = 'https://poe.ninja/poe1/api/economy/stash/current/item/history'

/** poe.ninja's per-item Currency Exchange detail endpoint, keyed by game
 *  version. Undocumented, and the only source for real exchange rates plus
 *  traded volume/hour and league-length daily history. Append
 *  `?league=<league>&type=<ninjaType>&id=<slug>`, where ninjaType is poe.ninja's
 *  raw overview type ('DivinationCard' -- the kebab category slug 404s) and slug
 *  comes from ninjaSlug() in external-link.ts. */
export const POE_NINJA_EXCHANGE_DETAILS: Record<1 | 2, string> = {
  1: 'https://poe.ninja/poe1/api/economy/exchange/current/details',
  2: 'https://poe.ninja/poe2/api/economy/exchange/current/details',
}

/** Scalpel's website (download, FAQ). Linked from the trade extension's "connect Scalpel" slot. */
export const SCALPEL_SITE_URL = 'https://scalpel.fourth.party'

/** Scalpel Trade browser extension on the Chrome Web Store (also installs in Edge). */
export const SCALPEL_TRADE_STORE_URL =
  'https://chromewebstore.google.com/detail/scalpel-trade/cmfpimncnhihbfadlhibckbkoalohhna'

/** Scalpel Trade on Firefox Add-ons. No locale in the path: Mozilla redirects to the visitor's own. */
export const SCALPEL_TRADE_FIREFOX_URL = 'https://addons.mozilla.org/firefox/addon/scalpel-trade/'

/** Scalpel's GitHub repo home. Base for the release/issue URLs below and the
 *  Support Development link in Settings. */
export const GITHUB_REPO_URL = 'https://github.com/scalpelpoe/scalpel'

/** GitHub releases page (user-facing, for manual download links in banners) */
export const GITHUB_RELEASES_PAGE = `${GITHUB_REPO_URL}/releases/latest`

/** GitHub new-issue page, opened (with a prefilled body) by the bug reporter */
export const GITHUB_NEW_ISSUE_URL = `${GITHUB_REPO_URL}/issues/new`

/** GitHub API for update checks */
export const GITHUB_RELEASES_API = 'https://api.github.com/repos/scalpelpoe/scalpel/releases/latest'

/** GitHub for Electron binary downloads (only during full version upgrades) */
export const ELECTRON_RELEASES = 'https://github.com/electron/electron/releases/download'

/** Discord invite, opened alongside a generated bug report */
export const DISCORD_INVITE_URL = 'https://discord.com/invite/nUNcrmEAP5'

/** Ko-fi tip jar, linked from the Support Development section in Settings */
export const KOFI_URL = 'https://ko-fi.com/scalpelpoe'

/** Raw GitHub URL prefix for the cheat-sheet starter packs hosted in this
 *  repo's /cheat-sheet-prefabs/ folder. Images are not bundled into the
 *  installer; they're fetched on demand when the user clicks "+ <Pack>" in
 *  Settings -> Sheets. */
export const CHEAT_SHEET_PREFAB_BASE_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/cheat-sheet-prefabs/'

/** Cyclon's Definitiv Guide - source of the PoE1 act starter-pack layout
 *  images (used with permission). Linked from the attribution line under
 *  the starter packs in Settings -> Sheets. */
export const DEFINITIV_GUIDE_URL = 'https://www.definitivguide.com/'

/** Runtime-fetched manifest of values that may change between releases (e.g.
 *  ninja league slugs). Fetched on app start; bundled copy in the repo root
 *  acts as the offline fallback. New leagues only need a push to main. */
export const MANIFEST_URL = 'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/manifest.json'

/** Runtime-fetched tier-data manifest (hash + schemaVersion). Polled on a timer;
 *  when its hash changes the client downloads the active game's tier JSON below.
 *  Bundled copies under src/shared/data/tiers are the offline fallback. */
export const TIER_DATA_MANIFEST_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/src/shared/data/tiers/tier-manifest.json'

/** Base URL for the per-game tier datasets. Append `tiers-poe1.json` / `tiers-poe2.json`. */
export const TIER_DATA_BASE_URL = 'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/src/shared/data/tiers/'

/** Runtime-fetched manifest for the premium-mods dataset (hash + schemaVersion).
 *  Polled daily; when its hash changes the client downloads the full
 *  premium-mods.json below. Bundled copy is the offline fallback. */
export const PREMIUM_MODS_MANIFEST_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/src/shared/data/items/premium-mods-manifest.json'

/** Full premium-mods dataset (single file covers both PoE1 and PoE2). */
export const PREMIUM_MODS_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/src/shared/data/items/premium-mods.json'

/** Allowlist of PoE2 trade2 "Endgame Filters" GGG currently indexes for search.
 *  Tiny file, fetched directly on launch (no manifest) so a chip can be re-enabled
 *  without an app release when GGG starts indexing its key. Bundled copy is the
 *  offline fallback. */
export const ENDGAME_FILTER_SUPPORT_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/src/shared/data/trade/endgame-filter-support.json'

/** "Powered by..." attribution links shown under the regex output bar. The
 *  underlying mod / regex data ships from these projects; we point users at the
 *  source so they can compare against the upstream tools and contribute upstream. */
export const POE_RE_URL = 'https://poe.re'
export const POE2_RE_URL = 'https://poe2.re'

/** URL of the curated plugin registry JSON (raw GitHub). Can be overridden
 *  via the pluginRegistryUrl setting for self-hosted registries. */
export const PLUGIN_REGISTRY_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel-plugins-registry/main/registry.json'

/** Construct the download URL for a plugin release asset on GitHub.
 *
 *  Dev-only override: when SCALPEL_PLUGIN_ASSET_BASE is set (unpackaged dev /
 *  local test harness), assets are fetched flat from `<base>/<file>` instead of
 *  GitHub releases. The registry's sha256 pin is still enforced against whatever
 *  bytes come back, so this loosens only the host, not the trust check. Never
 *  set in production. */
export function pluginReleaseAssetUrl(repo: string, version: string, file: string): string {
  // Read via globalThis so this stays valid in the types-only SDK dts build
  // (its tsconfig has no Node ambient types); undefined in browser contexts.
  const base = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.SCALPEL_PLUGIN_ASSET_BASE
  if (base) return `${base}/${file}`
  return `https://github.com/${repo}/releases/download/v${version}/${file}`
}

/** wraeclast.cards -- community stacked-deck drop tracker, reconciled against
 *  the fateweaver datamine and regenerated daily. Powers Div Card Explorer
 *  weights. Served CORS-open behind Cloudflare, so the renderer fetches it
 *  directly rather than through the main process. */
export const WRAECLAST_CARDS_URL = 'https://wraeclast.cards'
export const WRAECLAST_DROP_RATES_INDEX = `${WRAECLAST_CARDS_URL}/data/drop-rates/index.json`

/** Scalpel Trade extension: remotely overridable DOM selector table + its hash manifest. */
export const TRADE_SELECTORS_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/packages/trade-extension/data/selectors.json'
export const TRADE_SELECTORS_MANIFEST_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/main/packages/trade-extension/data/selectors-manifest.json'

/** Scalpel Trade extension: which stats each base and unique can have, one file per game, + its hash manifest. A daily
 *  job puts them on a branch of their own (publish-mod-data.yml), so `main` doesn't have them. */
export const MOD_POOLS_MANIFEST_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/mod-data/mod-pools-manifest.json'
/** Append `mod-pools-poe1.json` / `mod-pools-poe2.json`. */
export const MOD_POOLS_BASE_URL = 'https://raw.githubusercontent.com/scalpelpoe/scalpel/mod-data/'

/** Scalpel Trade extension: the tiers of each stat on each base, one file per game, + its hash manifest. The same job and
 *  branch as the lists above. */
export const MOD_TIERS_MANIFEST_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/mod-data/mod-tiers-manifest.json'
/** Append `mod-tiers-poe1.json` / `mod-tiers-poe2.json`. */
export const MOD_TIERS_BASE_URL = 'https://raw.githubusercontent.com/scalpelpoe/scalpel/mod-data/'

/** Scalpel Trade extension: how far each stat of a unique rolls, one file per game, + its hash manifest. The same job and
 *  branch again. */
export const UNIQUE_ROLLS_MANIFEST_URL =
  'https://raw.githubusercontent.com/scalpelpoe/scalpel/mod-data/unique-rolls-manifest.json'
/** Append `unique-rolls-poe1.json` / `unique-rolls-poe2.json`. */
export const UNIQUE_ROLLS_BASE_URL = 'https://raw.githubusercontent.com/scalpelpoe/scalpel/mod-data/'
