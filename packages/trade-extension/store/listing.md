# Store listing

What to paste into the Chrome Web Store, Edge Add-ons and Firefox Add-ons forms. Update it together with the extension.

## All stores

- **Name:** Scalpel Trade
- **Chrome Web Store ID:** `cmfpimncnhihbfadlhibckbkoalohhna`
- **Category:** Tools (Chrome), Productivity (Edge), Other (Firefox)
- **Language:** English
- **Website:** https://scalpel.fourth.party
- **Support:** https://github.com/scalpelpoe/scalpel/issues
- **Privacy policy:** https://live.scalpel.fourth.party/privacy#trade
- **License (Firefox):** GNU Affero General Public License v3.0 only
- **Icon:** `public/icon/128.png`
- **Screenshots:** `screenshots/`, in number order

### Short description

Chrome and Edge take this from the manifest. Paste it into Firefox.

> Bookmarks, search history, pins and price info for the Path of Exile trade site. Works with PoE1 and PoE2.

### Description

```
Scalpel Trade adds a sidebar and extra listing info to the official Path of Exile trade site. It works with PoE1 and PoE2.

SAVE YOUR SEARCHES
• Bookmark searches and sort them into folders, with class and currency icons.
• Import your folders from Better Trading.
• Go back to earlier searches in your search history.
• Pin listings to keep them in one place, even from different searches.
• See new listings from all your open live searches in one list.
• Export a backup of your bookmarks.
• Tabs are named after their search, so you can tell them apart.

SEE MORE ON EACH LISTING
• Price conversion: see what a price is worth in divines, chaos or exalts. Rates come from poe.ninja.
• Searched mods: the mods you searched for are marked on each listing.
• Mod tiers: weaker tiers are faded. Hover a tier to see the roll range.
• Sockets: see how many sockets an item has, and how many it can have.
• Links: open an item on the wiki or PoEDB.
• Copy button on PoE2 gear, to paste an item into other tools.
• Similar listings: copies of the same item from one seller show as one listing.
You can turn off everything here but the copy button.

FIND THE MOD YOU NEED
• Add a mod from a listing: point at it and click +, or Not to leave out items that have it. Click − to take it out of your search.
• Set the min and max of a mod by tier: click the arrow in the box and pick one, or type t2 for tier 2.
• Show only the mods your item or category can have in the stat filter box. Turn it on in the settings, or type ` first for one search. With it on, ` switches back to the full list.
• In a challenge league, when your search results have a mod that the filter hid, the filter shows it after that.

WITH THE SCALPEL APP (OPTIONAL)
Scalpel is a free, open-source overlay for Path of Exile. If it runs on the same computer:
• New listings from your live searches show up in game.
• When you open a price check on the trade site, the sidebar shows the item and the filters Scalpel used.
You don't need Scalpel to use this extension.

MAKE IT YOURS
Pick a theme, and put the sidebar on the left or the right.

PRIVACY
No account, no ads and no analytics. Your bookmarks, history, pins and live search finds stay in your browser. The lists of which mods an item can have, and of the tiers of each mod, come from Scalpel's repository on GitHub. What the mod filter learns from your results stays in your browser. The extension never reads your cookies or your sign-in, and it never buys, whispers or travels for you.

Scalpel Trade is free and open source: https://github.com/scalpelpoe/scalpel
It is based in part on Better Trading (MIT).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
```

## Chrome and Edge: privacy tab

**Single purpose**

> Helps you search and compare items on the official Path of Exile trade site: it saves searches and listings, narrows the stat filter list to the mods an item can have, fills in min and max by tier, adds a mod from a listing to the search form, and adds price, tier and socket info to the results.

**Permission reasons**

| Permission | Reason |
| --- | --- |
| `storage` | Saves the user's bookmarks, search history, pinned listings, new listings from live searches, settings and the mod filter's corrections in the browser. |
| `unlimitedStorage` | Bookmarks, history and pinned listings can grow past the default storage limit. Without it, a user with many bookmarks could lose new ones. |
| `scripting` | Adds the sidebar to the trade page only when the user opens it. The code is part of the extension package. This keeps the page fast for users who don't open the sidebar. |
| Host permissions | `pathofexile.com/trade` and `pathofexile2.com`: the trade pages where the sidebar and the listing info show up. `poe.ninja`: currency rates for the price conversion. `raw.githubusercontent.com/scalpelpoe/scalpel`: JSON data from our own public repository, with mod tiers, the lists of which mods an item can have, and the page layout of the trade site. |

**Remote code:** No, I am not using remote code.

If they ask: the files from GitHub are JSON data, which the extension checks before it uses them. None of it is run as code.

**Data usage**

- Tick **Website content**. The extension reads searches and listings on the trade pages. When the mod filter would hide a mod that a listing has, it keeps the item's name, base or category, the mod ids and the date, in the browser.
- Tick **Web history**. The search history saves the trade searches the user opened, with the time. It covers no other pages.
- Leave the rest empty.
- Tick all three statements at the end: no sale of data, no unrelated use, no use for credit or lending. All three are true.

**Notes for the reviewer**

```
How to test:
1. Open https://www.pathofexile.com/trade/search/Standard and search for an item. Sign in with a free account if the site asks.
2. The Scalpel Trade bar shows at the right edge of the page. Click the bookmark icon to open the sidebar.
3. Make a folder, then click "Add current search".
4. Click Pin on a listing. It shows up in the Pinned tab.
The PoE2 site (https://pathofexile2.com/trade) works the same way, but needs a free Path of Exile account.

While a trade page or the popup is open, the extension also tries to connect to ws://127.0.0.1, ports 37146 to 37149. That is the optional link to our open-source desktop app, Scalpel, on the same computer. If Scalpel isn't running, nothing happens. Nothing is sent to any server of ours.
```

## Firefox

- **Data collection:** none required, website content optional. It's set in the manifest.
- **Source code:** required, because the code is bundled. Upload the whole repository: `git archive --format=zip -o source.zip HEAD`.

**Notes for the reviewer**

```
The source is a monorepo. The extension is in packages/trade-extension and shares components with our desktop app.

Build on Node 22 with npm:
1. npm ci
2. npm --prefix packages/trade-extension run zip:firefox
The result is in packages/trade-extension/.output (scalpeltrade-extension-<version>-firefox.zip).

How to test:
1. Open https://www.pathofexile.com/trade/search/Standard and search for an item. Sign in with a free account if the site asks.
2. The Scalpel Trade bar shows at the right edge of the page. Click the bookmark icon to open the sidebar.
3. Make a folder, then click "Add current search".
4. Click Pin on a listing. It shows up in the Pinned tab.

Connection to our desktop app (optional, off by default):
The popup has a "Connect to Scalpel" button. It asks for the optional "website content" data permission. Until the user agrees, the extension opens no connection.
After that it connects to ws://127.0.0.1 (ports 37146 to 37149), where the Scalpel app listens on the same computer. It sends the new listings from the user's live searches, so Scalpel can show them in game. Nothing goes over the network. The connection is why the manifest sets its own content_security_policy: the default one would turn ws:// into wss://, and a local app has no certificate for that.
Scalpel also asks the user before it accepts a new Firefox install. You don't need Scalpel to test the rest.
```
