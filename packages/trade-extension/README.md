# @scalpel/trade-extension

Scalpel Trade is a browser extension (MV3) for the Path of Exile trade site. It runs in Chrome, Edge and Firefox. It is built with WXT from the root `node_modules` (no workspaces). License: AGPL-3.0-only.

It adds these to the PoE1 and PoE2 trade sites:

- Bookmarks, with import from Better Trading
- Search history
- Pinned listings
- Extra info on each listing: price conversion, searched mods, similar listings, max sockets and mod tiers
- A link to the Scalpel app on the same computer: a search you open from Scalpel's price check shows the item and its filters in the sidebar. New listings from your live searches go to Scalpel too (the item, its price, and the seller's account and character name), and Scalpel shows them in game. You can mute a live search in the sidebar. Keep the live search tab open: if your browser puts the tab to sleep, the live search can stop. It works in Chrome and Edge for now. Turn it off in Scalpel under Settings, Trade, "Connect to the Scalpel Trade browser extension".

## Develop

From the repo root (install once with `npm install`):

```
npm --prefix packages/trade-extension run dev          # Chrome, with HMR
npx vitest run packages/trade-extension                # tests
npm run typecheck
npm run lint
npm run storybook                                      # sidebar, settings, about and popup stories
```

## Build

```
npm --prefix packages/trade-extension run build:chrome
npm --prefix packages/trade-extension run build:firefox
```

Output lands in `.output/chrome-mv3` and `.output/firefox-mv3`. Edge uses the Chrome build.

## Load unpacked

- Chrome / Edge: open `chrome://extensions` (`edge://extensions`), turn on Developer mode, choose Load unpacked, and pick `.output/chrome-mv3`. The unpacked build has a fixed id (the manifest `key` in `src/manifest-config.ts`), so Scalpel can recognize it. Chrome 116 or newer.
- Firefox: open `about:debugging#/runtime/this-firefox`, choose Load Temporary Add-on, and pick `.output/firefox-mv3/manifest.json`. Temporary add-ons last until Firefox restarts. Firefox 140 or newer.

Bookmarks saved under the old, random unpacked id stay with that id. Export them before the first reload of the new build, then import them afterwards.

## Zip for the stores

```
npm --prefix packages/trade-extension run zip:chrome
npm --prefix packages/trade-extension run zip:firefox
```

Both load `store.env`, which sets `SCALPEL_STORE_BUILD` so `wxt.config.ts` leaves the `key` out (the stores assign their own id). Both write to `.output/` (git-ignored): `scalpeltrade-extension-<version>-chrome.zip` for the Chrome Web Store and Edge Add-ons, and `scalpeltrade-extension-<version>-firefox.zip` for AMO. WXT also writes `scalpeltrade-extension-<version>-sources.zip` for the Firefox build, but it only contains this package. The build also imports repo-root files (`src/shared`, the renderer's `styles.css` and components, the root `tailwind.config.js` and `node_modules`), so for AMO upload an archive of the whole repository instead (`git archive HEAD`) and tell the reviewer to run `npm ci` and then `npm --prefix packages/trade-extension run build:firefox`. The version comes from `package.json`; bump it together with `CHANGELOG.md`.

Store notes:

- Firefox needs `browser_specific_settings.gecko`: the add-on id `scalpel-trade@fourth.party`, `strict_min_version` 140.0 and `data_collection_permissions: { required: ['none'], optional: ['websiteContent'] }` (AMO requires the declaration for new add-ons). It also needs its own `content_security_policy`: Firefox's default turns the `ws://` link to Scalpel into `wss://`. All four are set in `src/manifest-config.ts`.
- The zip carries `THIRD-PARTY-NOTICES.txt` (from `public/`) with the license text of everything it bundles. Regenerate it when a bundled dependency changes.
- Privacy policy: <https://live.scalpel.fourth.party/privacy#trade>. The page is `packages/stream-viewer/web/public/privacy.html`. Update it first when the extension reads, saves or sends something new.
- Store listing: the text, privacy answers, reviewer notes and screenshots are in `store/`.
- Store privacy answers: declare "Website content" and "Web history" (the search history). Chrome counts reading a page as handling user data, even when the data stays on the computer. The extension reads the searches and listings on trade pages, and pins keep the seller's account and character name in the browser. It sends new live search listings, with those names, to the Scalpel app on the same computer (127.0.0.1). Nothing goes to us or to any other service. It downloads prices (poe.ninja, which gets the game and league), trade site and tier data (raw.githubusercontent.com) and item art (web.poecdn.com). In Firefox the link stays off until the user clicks Connect to Scalpel in the popup and agrees to share website content. Scalpel then asks once per Firefox install, because Firefox gives every install a random id.

## Releasing

The trade-site selector table has a remote copy: the background fetches `data/selectors.json` (verified against `data/selectors-manifest.json`) from the Scalpel repository's `main` branch and it overrides the table bundled in the extension. A remote table that lacks a key the installed build needs is rejected, and that build falls back to its bundled table.

- Merge `data/selectors.json` changes to `main` no later than the extension release that needs them. Merged after the release, installed copies keep running on their bundled table until it lands.
- Every released build picks up a merged table within 6 hours, so a selector change on `main` must also suit the builds already in the stores.
- Run `npm run build-trade-selectors` after editing `data/selectors.json`, so the manifest hash matches (a test checks it).

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Saves bookmarks, history, pins and settings in `chrome.storage.local`. |
| `unlimitedStorage` | Bookmark and history data can outgrow the default quota. |
| `scripting` | The background injects the sidebar bundle (React and the pages) into the trade tab only when the sidebar is first opened, so the script that always loads stays small. |
| Host: `pathofexile.com/trade*` (`/trade` and `/trade2`) and all of `pathofexile2.com` (with and without `www.`) | The content scripts that read search results and draw the sidebar and row decorations. The sites are single-page apps: a link from the home page to the trade site never loads new scripts, so on pathofexile2.com the scripts run on every page and stay idle (nothing drawn, no rows watched) until the route is a trade page. |
| Host: `poe.ninja` | Currency rates for price conversion. |
| Host: `raw.githubusercontent.com/scalpelpoe/scalpel/*` | Remote-updatable trade-site selector table and mod tier data, from the Scalpel repository only. |

What it doesn't do:

- It never reads cookies or session data, and never asks for the `cookies` permission.
- It never does anything on the trade site for you. It doesn't whisper, travel to hideouts or send requests to the trade API. It only reads the results that the page already loaded. It only fills in the search form for you when you turn that on: the `~` in front of your stat search (Always fuzzy stat search), and the numbers you scroll or drag (Scroll to change numbers, Drag to change numbers). You still press Search yourself.

## WXT version

WXT is pinned to 0.20.6. Later 0.20.x releases use Rollup-style plugin `filter` objects that Vite 5 (the repo's version) ignores, so the `url:` download plugin tries to fetch every module and the build fails. Bump WXT only together with Vite.
