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

Chrome and Edge take this from the manifest. Firefox has its own, with "Integrates with Scalpel. If you want." at the end.

> Bookmarks, search history, pins and price info for the Path of Exile trade site. Works with PoE1 and PoE2.

### Description

Firefox reads two backticks as code and drops them. Keep it to one in the whole text.

```
Scalpel Trade adds a sidebar and extra listing info to the official Path of Exile trade site. It works with PoE1 and PoE2.

SAVE YOUR SEARCHES
• Bookmark searches and sort them into folders and subfolders, with class and currency icons.
• Import your folders from Better Trading.
• Go back to any earlier search: the history keeps them all until you clear it, and you can search it by item, mod or league.
• Pin listings to keep them in one place, even from different searches.
• See new listings from all your open live searches in one list.
• Buy several items in one trip: see which sellers have more than one of the listings you loaded, and what they cost together.
• Tabs are named after their search, so you can tell them apart.
• Export a backup of your bookmarks.

SEE MORE ON EACH LISTING
• Price conversion: see what a price is worth in divines, chaos or exalts. Rates come from poe.ninja.
• Searched mods: the mods you searched for are marked on each listing.
• Mod tiers: hover a tier to see the roll range possibilities.
• Sockets: see how many sockets an item has, and how many it can have.
• Mageblood: see what each Legacy mod does on PoE2.
• Links: open an item on the wiki or PoEDB.
• Copy button in PoE2.
• Similar listings: copies of the same item from one seller show as one listing.

FIND THE MOD YOU NEED
• Found a mod you like on a listing? Point at it and click Add to search for it, or Not to leave it out.
• Pick a tier for min or max. Click the arrow in the box, or type t.
• Looking for a unique? Drag a slider to set the rolls you want. The orange ends are rolls only corruption can reach.
• Show only the mods your item or category can have in the stat filter box. Turn it on in the settings, or type ` first for one search.

WITH THE SCALPEL APP (OPTIONAL)
Scalpel is a free, open-source overlay for Path of Exile. Running it with this extension adds power:
• New listings from your live searches show up in game.
• When you open a price check on the trade site, the sidebar shows the item and the filters Scalpel used.
You don't need Scalpel to use this extension.

PRIVACY
No account, no ads and no analytics. Your bookmarks, history, pins and live search listings stay on your computer. The lists of mods, tiers and rolls come from Scalpel's repository on GitHub. What the mod filter learns from your results stays in your browser. The extension never reads your cookies or your sign-in, and it never buys, whispers or travels for you.

Scalpel Trade is free and open source: https://github.com/scalpelpoe/scalpel
It is based in part on Better Trading (MIT).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
```

## Chrome and Edge: privacy tab

**Single purpose**

> Helps you search and compare items on the official Path of Exile trade site: it saves searches and listings, narrows the stat filter list to the mods an item can have, fills in min and max by tier or with a slider, adds a mod from a listing to the search form, and adds price, tier and socket info to the results.

**Permission reasons**

| Permission | Reason |
| --- | --- |
| `storage` | Saves the user's bookmarks, search history, pinned listings, new listings from live searches, settings and the mod filter's corrections in the browser. |
| `unlimitedStorage` | Bookmarks, history and pinned listings can grow past the default storage limit. Without it, a user with many bookmarks could lose new ones. |
| `scripting` | Adds the sidebar to the trade page only when the user opens it. The code is part of the extension package. This keeps the page fast for users who don't open the sidebar. |
| Host permissions | `pathofexile.com/trade` and `pathofexile2.com`: the trade pages where the sidebar and the listing info show up. `poe.ninja`: currency rates for the price conversion. `raw.githubusercontent.com/scalpelpoe/scalpel`: JSON data from our own public repository, with mod tiers, the roll ranges of uniques, the lists of which mods an item can have, and the page layout of the trade site. |

**Remote code:** No, I am not using remote code.

If they ask: the files from GitHub are JSON data, which the extension checks before it uses them. None of it is run as code.

**Data usage**

- Tick **Website content**. The extension reads searches and listings on the trade pages. When the mod filter would hide a mod that a listing has, it keeps the item's name, base or category, the mod ids and the date, in the browser.
- Tick **Web history**. The search history saves the trade searches the user opened, with the time, until the user removes them. It covers no other pages.
- Leave the rest empty.
- Tick all three statements at the end: no sale of data, no unrelated use, no use for credit or lending. All three are true.

**Notes for the reviewer**

```
How to test:
1. Open https://www.pathofexile.com/trade/search/Standard and search for an item. Sign in with a free account if the site asks.
2. The Scalpel Trade bar shows at the right edge of the page. Click the bookmark icon to open the sidebar.
3. Make a folder, then click "Add current search".
4. Click Pin on a listing. It shows up in the Pinned tab.
5. Point at a mod on a listing and click Add. It goes into the search form. The extension never searches by itself.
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
5. Point at a mod on a listing and click Add. It goes into the search form. The extension never searches by itself.

Connection to our desktop app (optional, off by default):
The popup has a "Connect to Scalpel" button. It asks for the optional "website content" data permission. Until the user agrees, the extension opens no connection.
After that it connects to ws://127.0.0.1 (ports 37146 to 37149), where the Scalpel app listens on the same computer. It sends the new listings from the user's live searches, so Scalpel can show them in game. Nothing goes over the network. The connection is why the manifest sets its own content_security_policy: the default one would turn ws:// into wss://, and a local app has no certificate for that.
Scalpel also asks the user before it accepts a new Firefox install. You don't need Scalpel to test the rest.
```
