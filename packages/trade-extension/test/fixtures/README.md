# Trade-site fixtures

Captured 2026-12-16 from a real, signed-in Chrome. Account and character names are replaced with `SellerN#0000` / `CharN`. Each fetch response is trimmed to 4 listings.

| Dir | Site | League |
|---|---|---|
| `poe1/` | `www.pathofexile.com/trade` | Standard |
| `poe2/` | `pathofexile2.com/trade` (PoE2 1.0 site, login required) | Conquerors of Wraeclast |
| `poe2-legacy/` | `www.pathofexile.com/trade2` | Standard |

Files per dir:
- `search-request.json`: the POST body.
- `search-response.json`: `{id, total, result[]}` trimmed to 10 ids.
- `fetch-response.json`.
- `results.html`: the full page after results render.
- `unknown-search.html`: a bogus slug.

## Findings

- **Transport:** all three sites call the trade API with `fetch`, not XHR. The tap still wraps both.
- **API paths:**
  - PoE1: `/api/trade/{search,fetch}`
  - Legacy PoE2: `/api/trade2/{search,fetch}/poe2/...`
  - New PoE2: `pathofexile2.com/api/trade/{search,fetch}/poe2/<league>`. Fetch carries `?query=<id>&realm=poe2`.
- **Search slugs are now the query itself.** The URL slug after the league is `base64url(gzip(JSON.stringify(body.query)))`. Example: `H4sIAAAA...` decodes to `{"status":{"option":"online"},"stats":[...],"filters":{...}}`. Slugs no longer expire, and any query can be turned into a URL client-side. Old short ids (Better Trading era) may be dead.
- **`?q=` is ignored on pathofexile2.com.** The page loads the default search. Build slug URLs instead.
- **Mod data is no longer in `extended.mods`.** `item.explicitMods` (and the other `*Mods` arrays) are objects: `{ description, domain, hash: 'stat.explicit.stat_N', mods: [{ name, tier, level, magnitudes }] }`. `name` is the affix name and `tier` is `"P1"`/`"S3"`. `extended.hashes` still exists.
- **DOM:** all three sites render results through the same Vue markup: rows with `data-id`, `.item-popup__*` classes and `.character-name`.
