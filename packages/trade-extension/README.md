# @scalpel/trade-extension

Scalpel Trade is a browser extension (MV3) for the Path of Exile trade site. It runs in Chrome, Edge and Firefox. It is built with WXT from the root `node_modules` (no workspaces). License: AGPL-3.0-only.

It adds these to the PoE1 and PoE2 trade sites:

- Bookmarks in folders, with one level of subfolders, and import from Better Trading. A subfolder is a folder with a `parentId` (read it with `folderTree` in `src/bookmarks/tree.ts`), so version 0.2.1 and older show it as a folder of its own. In an export it comes after its folder, as "Folder / Subfolder", which is also its name after an import in Better Trading or those versions.
- Search history: every search you ran on the trade site, with a search box for the item, mods and league. It stays until you clear it or uninstall the extension, and a bookmarks export doesn't include it. The background makes every change (`src/background/history-log.ts`), so two tabs can't undo each other's. `history` in `chrome.storage.local` holds the newest searches, and each full block of 200 moves to `history:0`, `history:1` and so on (`src/history/blocks.ts`). A page loads them only while its History page is open.
- Pinned listings
- A Live page in the sidebar: the new listings from the live searches in every open tab, in one list, newest first. "Go to listing" goes to the tab that found it. The extension runs no live search itself: keep the live search tabs open, and the trade site's limit on live searches still counts. If your browser puts a tab to sleep, that search finds nothing. The background keeps the list (`src/background/live-finds.ts`), at most 50 listings, until the browser restarts. It works without the Scalpel app, and muting a search for Scalpel doesn't take it off the list.
- A Sellers page in the sidebar: the sellers with two or more of the listings that the site loaded for your search, with what all of them cost together. Click a listing to go to it in the results. A thin rainbow edge drifts around the page's icon when a search first has such a seller. It goes away when you open the page, and only a new search brings it back (`src/content/sellers-cue.ts`). It reads only what the page already loaded (`src/listings/sellers.ts`) and never loads more. Prices in several currencies are added up with the poe.ninja rates of the price conversion. Without those rates, or with the conversion off, the total shows each currency on its own, and "Lowest total" only works when all prices are in one currency. It puts sellers with a listing that has no price last. The site's "Collapse Listings by Account" filter leaves one listing per seller, so the page says so when it's on. Searches that Scalpel opens have it on by default.
- Extra info on each listing: price conversion, searched mods, similar listings, max sockets, mod tiers, PoE2 Mageblood legacy effects, and links to the wiki and PoEDB
- A copy button on PoE2 gear listings, where the site has none. The background builds the text from the listing (`src/shared/listing-copy-text.ts`, which the app uses too), because it needs the list of all bases.
- Tab names: the bookmark's name, or the item and mods you searched for
- The stat filter box shows only the mods that the item in your search can have ("Only mods the item can have"). Type a backtick first to switch it for one search. It's on until you turn it off in the settings.
- Tiers in the search form: type `t` in the min or max of a mod to pick from its tiers. `t2`, Tab, `t1`, Enter fills in tier 2 to tier 1. It's on until you turn it off in the settings.
- A slider under min and max on the mods of a unique, over the range that the mod rolls. When you add such a mod, both boxes get its range. The orange ends are rolls that only corruption reaches. It's on until you turn it off in the settings.
- `+`, `−` and Not on the mods of a listing: they add the mod to the search form, or take it out. It's on until you turn it off in the settings.
- A text size for the sidebar, in the settings under Appearance. It scales the panel only, not the popup or what the extension adds to listings.
- A link to the Scalpel app on the same computer: a search you open from Scalpel's price check shows the item and its filters in the sidebar. New listings from your live searches go to Scalpel too (the item, its price, and the seller's account and character name), and Scalpel shows them in game. You can mute a live search in the sidebar. Keep the live search tab open: if your browser puts the tab to sleep, the live search can stop. Turn it off in Scalpel under Settings, Trade, "Connect to the Scalpel Trade browser extension".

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

A dev build without a dev server, with the mod data of this checkout (see Item mod filter):

```
npm --prefix packages/trade-extension run build:dev
```

Output lands in `.output/chrome-mv3-dev` (`run dev` writes there too, so don't run both). Load it like the other builds.

## Where code lives

- `src/entrypoints/` — WXT entrypoints: `background.ts` (service worker), `tap.content.ts` (`MAIN` world at `document_start`), `trade.content.ts` (isolated content script), `sidebar.ts` (lazy-injected React bundle), and `popup/`.
- `src/tap/` — `MAIN`-world network tap that reads trade API responses and posts messages to the content script.
- `src/page/` — `MAIN`-world hooks into the trade site's Vue store and form controls (`stat-box`, `stat-field`, `search-form`).
- `src/content/` — isolated content script: mounts the sidebar shell, watches routes and listing rows, runs enhancers, and handles keyboard/field features (`item-mods`, `tier-entry`, `roll-slider`, `load-pace`, `tab-title`).
- `src/enhancers/` — row-level listing decorations (price conversion, tier badges, stat highlights, copy item, add/remove mods, pins, links).
- `src/sidebar/` — React UI (pages, components, Storybook stories) injected on demand via `scripting.executeScript` so the always-on content script stays React-free.
- `src/background/` — service worker message handler, remote data caches (`prices`, `mod-pools`, `mod-tiers`, `unique-rolls`, `remote-json`), the `history-log` and `live-finds` lists, and query rebuilding.
- `src/link/` — local WebSocket bridge (`127.0.0.1`) to the Scalpel desktop app, live-search forwarding, and Firefox consent flow.
- `src/site/` — trade-site URL/slug parsing and remote-updatable CSS selector table client.
- `src/listings/`, `src/mod-pools/`, `src/mod-tiers/`, `src/unique-rolls/` — pure domain logic for listing normalization, search values, mod-pool filtering, tier resolution, and the scale of the roll slider.
- `src/bookmarks/`, `src/history/`, `src/pins/`, `src/live-finds/`, `src/settings/`, `src/storage/` — feature stores and `chrome.storage.local` persistence/schema.
- `src/config.ts`, `src/manifest-config.ts`, `src/messages.ts` — match patterns, Chrome/Firefox manifest settings, and cross-context message contracts.
- `data/` — bundled selector table (`selectors.json`, `selectors-manifest.json`); `store/` holds store listings/screenshots; `test/fixtures/` holds PoE1/PoE2 test fixtures.

## Item mod filter

The option "Only mods the item can have". A new patch or league needs no work.

### Data

`.github/workflows/publish-mod-data.yml` runs `scripts/build-mod-pools.mjs` every day and pushes the result to the branch `mod-data`, which has one commit and no history. Released builds read it from there, so nobody merges anything, and `main` doesn't have the files. The sources are RePoE-fork, Path of Building, the trade site's stat list and Sidekick (see the root `THIRD-PARTY-NOTICES.md`). When the site refuses GitHub's servers, the job uses the stat list it saved last, with Sidekick's copy on top. The item categories come from Sidekick alone. When its file is gone or has another form, the job uses the last published ones, and a new category is missing until `readCategories` in `scripts/mod-pools/sources.mjs` can read the file again. Both cases only print a `WARNING:`. GitHub turns off scheduled workflows in a public repository after 60 days without activity: turn it on again on the Actions page.

A dev build reads its own copy of the data. Make it from the repo root, before `run dev` or `run build:dev`:

```
npm run build-mod-pools
```

It writes to `data/` (git-ignored). Without the files the filter does nothing in a dev build. After a new data build, build the extension again (or restart `run dev`) and reload it. `-- --cache <dir>` keeps the downloads for the next run, and `-- --report` prints the stats that are unexplained, in doubt or on no item, and why.

### Frozen lists

`scripts/mod-pools/snapshot-poe1.json` and `snapshot-poe2.json` list every mod family and stat id of the day of the filter's first release. What isn't in them is new, and new mods stay visible until the data knows where they go. Never write them again for a new league: the old rules would then hide newer mods.

The hand-made lists next to them (`curated.mjs`, `slots.json`, `cultivated.json`, `site-checked.json`) need no upkeep either. Each says at the top how to correct it.

### In the browser

- Over 300 stats that the data knows nothing about, and the filter steps aside: the site's own list shows. The box says why when the setting is on, or after a backtick. It does the same for an item that the data has nothing for. When no item is picked, or the data can't be had, it says so only after a backtick (with the setting on, that takes two: the first one switches the filter off).
- When results that the site loaded anyway have a mod that the filter hides for that item, the extension remembers it and shows it from then on. It learns only while the filter is in use (the setting is on, or you typed a backtick on this page). It keeps the game, the item's name, base or category, the stat ids and the date in `chrome.storage.local`, for up to 120 days after a listing last had the mod, and at most 3,000 per game (one for each item and stat), the newest. Nothing about it leaves the browser. From the 5th such mod on one base or unique, a search for it gets the site's full list. Permanent and private leagues teach nothing.

A dev build says in the trade page's console what it checked, while the filter is in use (the setting is on, or you typed a backtick on this page):

```
[item-mods] 10 items, 57 mods, 1 hidden (all: 57, 1)
[item-mods] hidden on <item>: <stat id>
```

That is the listings read, the stats on those it could judge, and those of them that the data file alone hides. `all` has the last two numbers since the page loaded. `0 mods` means that the results are from a permanent or private league, or that the build has no data files.

### When the daily job fails

Users keep the last published files, so it can wait. The reason is at the end of the log. `WARNING:` lines don't stop the job.

- `A source looks broken:`, then one line for each problem:
  - `poe2 uniques: 520 last time, 410 now`: a source or the lists lost over 10% (over half for `shown`, the length of all lists). Check the source. If the loss is real, use `force`.
  - `should be ...`, `missing`, `empty`, `none of ... has the ...` or `... entries have a field that is missing or of another type`: a source changed its format or renamed something. Fix `scripts/mod-pools`. `force` would publish only what can still be read.
- `poe1: no bench from upstream. HTTP 404 for ... --force goes on without it`: a source moved or is gone. If it moved, change its address in `scripts/mod-pools/sources.mjs`. If it is gone for good, `force` publishes without it, but only once: the next daily run stops again. So also take it out of `sources.mjs` (its download and `REQUIRED`) and of `FIELDS` in `source-check.mjs`.
- `HTTP 404 for ...` without such a text: the mods, base items or translations moved. Change the address in `sources.mjs`.
- `HTTP 503 for ...`, `HTTP 429 for ...` or a timeout: the job tried three times. Run it again later.
- `... item mods have no text upstream`: RePoE-fork published a broken export. Wait for the next one.
- `... is broken` or `No ... in last, but other files are there`, with `--force goes on without it`: a file on `mod-data` is broken or missing. Use `force`.
- `poe1: no stat list from the trade site, and no last one.` or `poe1: no categories from Sidekick, and no last ones.`: build on your own machine with `npm run build-mod-pools -- --out <empty folder>`, which takes the last ones from `data/`. Push the files in that folder to `mod-data` by hand, as its only commit (the last step of the workflow shows how).

To use `force`: Actions, Publish mod data, Run workflow, and tick "Publish even if a source looks broken". It skips every check, and later runs compare with what it published, so read its log too. It doesn't help without the mods, base items, translations, categories or stat list, or when a host has a problem.

## Tiers in min and max

The option "Search by tiers (when applicable)". A new patch or league needs no work here either.

- The files `mod-tiers-poe1.json`, `mod-tiers-poe2.json` and `mod-tiers-manifest.json` come from the same daily job and `npm run build-mod-pools`. They have their own manifest, so a problem with them never holds back the item mod filter. `scripts/mod-pools/tiers.mjs` makes them and says at the top how tiers are counted.
- The number of a tier is its place in the list of mods that give the same stats, from the same source, on that base. It is the number that the game and the trade site show. Unveiled, ducat, mercenary, desecrated and conqueror mods have no tiers here and don't count, and neither do implicits, crafted mods and essences.
- The page script (`src/page/stat-field.ts`) says which stat a box is for, with an event that arrives before the next key does. The background knows the tiers (`src/background/mod-tiers.ts`), and `src/content/tier-entry.ts` handles the keys.
- Boxes that have tiers get a chevron (`src/content/tier-chevron.ts`). It looks at the whole form after each change: the page script says which stat each box is for, and the background whether that has tiers on the selected item. It is a background of the site's own box, and a press at the start of the box counts as a press on it. The list then opens as after a pick: the keyboard stays with the box.
- With a base picked, the list has that base's tiers. With a category or no item, it has a list for each item type. When several types have different numbers, nothing is highlighted until you pick one, because tier 2 is not the same number for each.
- With a number in the other box, the list has only the tiers that make a range with it: in max those that reach min, in min those that start at max or lower. Where low numbers are best and the other number is of a tier, it has all of them, and a pick makes both boxes cover both tiers.
- After a pick, going straight to the other box brings the list along. The keyboard stays with the box until `t` or an arrow key, so a typed number is a number and Enter searches.
- A searched mod on a listing is orange when its number is high enough but its tier isn't (part of "Mod tiers"). The min must be exactly the lowest roll of a tier on that base (the max, where low numbers are best), however it got there, so this also works for bookmarks and shared links. When you raise the min after that, the tier still counts, until you go below its lowest roll or search without the mod (`src/mod-tiers/searched-numbers.ts`). That lasts until you reload the page. `src/mod-tiers/searched.ts` compares the roll range that the listing gives with those of the tiers. A line that is two mods ("P6 + P8") is orange when neither is good enough. A mod whose range is not that of a known tier gets no mark.

When the daily job ends with `The tier or roll files look broken. The last ones stay.`, everything else was published and users keep the last tiers. The lines before it give the reason: `poe1 tiers: 40210 last time, 18000 now` is a loss (over 10% of the bases, the stats or the stats of prefixes and suffixes, or over half of the tiers), and `force` takes it if it is real. Any other text is an error in `scripts/mod-pools`, which `force` doesn't get past.

## Prefixes and suffixes

The option "Prefix and suffix labels". A new patch or league needs no work here either.

- `affixes` in the `mod-tiers-` files says for each item type which stats its prefixes and its suffixes give. Unlike the tiers, it also has the stats without a number, and those of essences and of mods that don't roll. A file from before that field, or a mod that isn't in it, gives no chip.
- A chip goes by the selected base's type, else by all types of the category, else by all types. So a mod can be both without an item, and only a prefix after you pick one. Uniques have no chips.
- The site has a hidden "explicit" chip in front of these mods, in the list of the stat filter box and on the filters. `src/content/affix-chips.ts` sets an attribute on it, and `affix-chips.css` does the rest. The page script says which mod each row is (`src/page/stat-field.ts`).

## Roll sliders for uniques

The option "Roll sliders for uniques". A new patch or league needs no work here either.

- The files `unique-rolls-poe1.json`, `unique-rolls-poe2.json` and `unique-rolls-manifest.json` come from the same daily job and `npm run build-mod-pools`, with their own manifest. `scripts/mod-pools/unique-rolls.mjs` makes them from Path of Building's uniques.
- The range is that of the unique as it drops today. Old versions can lie outside of it, and the boxes still take any number. Several lines of one stat count together, and a unique with variants gets the range over all of them. A stat with a line that the build can't read, and one that doesn't roll, gets no slider.
- The orange ends go 22% past each end of the range, by that end's own size. That is how far corruption moves a unique's roll in both games. They always take the same part of the track, so they are not to scale. Implicits have none, as corruption doesn't move them. An implicit that another mod of the unique makes bigger has no slider.
- `src/content/roll-slider.ts` draws the sliders. It looks at the whole form after each change, like the chevrons of the tiers (`src/content/stat-fields.ts`). It writes the site's own boxes and never searches.
- A mod that the user picks in the site's stat box, while a unique is selected, gets its lowest normal roll as min and its highest over-roll as max. Only when both boxes are empty, and only once. A search that the site loads keeps its empty boxes, which mean no limit: there the handle is at the far end.
- The slider is in the room under the row (`src/content/roll-slider-row.css`), so nothing in the site's row moves.

When the daily job ends with `The tier or roll files look broken`, the lines after `The roll files look broken:` give the reason, and the rest works as for the tiers.

## Mods from listings

The option "Add mods from listings".

- The page script (`src/page/search-form.ts`) changes the form the way the site's own stat filters do: a commit on its store, then `save`, which updates the address. It looks at the form at that moment, never at what a listing showed, and it never searches. When the site has no such store or `save`, there are no buttons.
- `src/listings/search-value.ts` works out the number: the lowest roll of the mod's tier, or the item's own number when that is lower or there is no range. The site's text of the stat says which numbers count. A negative mod gets a max. When it isn't certain, the mod is added without a number.
- `+` goes to the first And group that is on. It switches a switched-off filter back on, and it moves a mod out of a Not group. `−` takes the mod out of every group that the search wants it in, or out of the Not groups when it is only there. Groups that are off stay as they are.
- Not is on mods that the search doesn't have. It puts the mod in the first Not group that is on, or a new one, without numbers, so the search leaves out every item with the mod, whatever its roll. A group that the buttons added goes away again when it is empty.
- The way back to what the last search had, before the next one, puts the form back exactly. After a search, `+` still gives back the numbers that you set yourself, until you reload the page.
- The button is made when the pointer is on a line (`src/enhancers/add-mods.ts`): a page has hundreds of mods, and the highlight already shows which ones the search has.
- The buttons are at the right end of the line, where the site shows the affix name on hover. The name goes to their left (and left of the tier in the compact layouts). It scrolls when it is too long, and goes under the buttons when there is hardly any room. The rules are in `src/content/add-mods-line.css`.
- The bar with the second Search button (`src/content/search-bar.ts`) hides while the site's own is in view.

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
- Store privacy answers: declare "Website content" and "Web history" (the search history). Chrome counts reading a page as handling user data, even when the data stays on the computer. The extension reads the searches and listings on trade pages, and pins keep the seller's account and character name in the browser. It sends new live search listings, with those names, to the Scalpel app on the same computer (127.0.0.1). Nothing goes to us or to any other service. It downloads prices (poe.ninja, which gets the game and league), trade site, mod tier, unique roll and mod list data (raw.githubusercontent.com) and item art (web.poecdn.com). When the item mod filter would hide a mod that a listing has, it keeps the item's name, base or category, the mod ids and the date, in the browser. In Firefox the link stays off until the user clicks Connect to Scalpel in the popup and agrees to share website content. Scalpel then asks once per Firefox install, because Firefox gives every install a random id.

## Releasing

The trade-site selector table has a remote copy: the background fetches `data/selectors.json` (verified against `data/selectors-manifest.json`) from the Scalpel repository's `main` branch and it overrides the table bundled in the extension. A remote table that lacks a key the installed build needs is rejected, and that build falls back to its bundled table.

- Merge `data/selectors.json` changes to `main` no later than the extension release that needs them. Merged after the release, installed copies keep running on their bundled table until it lands.
- Every released build picks up a merged table within 6 hours, so a selector change on `main` must also suit the builds already in the stores.
- Run `npm run build-trade-selectors` after editing `data/selectors.json`, so the manifest hash matches (a test checks it).

A release that needs new files on the `mod-data` branch, such as the first one with the tier and roll files, goes in this order:

1. Merge to `main`.
2. Run "Publish mod data" once by hand (Actions, Publish mod data, Run workflow).
3. Check that `mod-tiers-poe1.json`, `mod-tiers-poe2.json`, `mod-tiers-manifest.json`, and the same three of `unique-rolls-`, are on the branch.
4. Only then upload to the stores.

If the upload comes first, every `t` in a min or max box says "Couldn't load the tiers", and uniques have no sliders, until the files are there. The prefix and suffix chips need `affixes` in the tier files in the same way.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Saves bookmarks, history, pins, live search finds, settings and the item mod filter's corrections in `chrome.storage.local`. |
| `unlimitedStorage` | Bookmark and history data can outgrow the default quota. |
| `scripting` | The background injects the sidebar bundle (React and the pages) into the trade tab only when the sidebar is first opened, so the script that always loads stays small. |
| Host: `pathofexile.com/trade*` (`/trade` and `/trade2`) and all of `pathofexile2.com` (with and without `www.`) | The content scripts that read search results and draw the sidebar and row decorations. The sites are single-page apps: a link from the home page to the trade site never loads new scripts, so on pathofexile2.com the scripts run on every page and stay idle (nothing drawn, no rows watched) until the route is a trade page. |
| Host: `poe.ninja` | Currency rates for price conversion. |
| Host: `raw.githubusercontent.com/scalpelpoe/scalpel/*` | Remote-updatable trade-site selector table, mod tiers, the roll ranges of uniques and the lists of which mods an item can have, from the Scalpel repository only. |

What it doesn't do:

- It never reads cookies or session data, and never asks for the `cookies` permission.
- It never does anything on the trade site for you. It doesn't whisper, travel to hideouts or send requests to the trade API. It only reads the results that the page already loaded. It only fills in the search form when you ask for it: the numbers of a tier that you pick from the list (Search by tiers (when applicable)), the roll range of a unique's mod when you add it, and the numbers you set with its slider (Roll sliders for uniques), a mod that you click `+`, `−` or Not on (Add mods from listings), and, once you turn them on, the `~` in front of your stat search (Always fuzzy stat search) and the numbers you scroll or drag (Scroll to change numbers, Drag to change numbers). You still press Search yourself. After such a click there is a second Search button near the listings, which presses the site's own. It can make the site ask less often, never more: the site loads more listings when you scroll near the end, and the extension keeps at least a second between those loads, and holds them after a 429 until the wait is over (`src/content/load-pace.ts`). One thing happens with every setting off: a backtick at the start of the stat filter box is taken out, because it switches the item mod filter. While that filter is on, the box lists only the mods that the item can have.

## WXT version

WXT is pinned to 0.20.6. Later 0.20.x releases use Rollup-style plugin `filter` objects that Vite 5 (the repo's version) ignores, so the `url:` download plugin tries to fetch every module and the build fails. Bump WXT only together with Vite.
