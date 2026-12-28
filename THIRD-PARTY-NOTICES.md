# Third-Party Software Notices

Scalpel includes the following third-party software and data:

---

## Data Sources

### poe.re (veiset/poe-vendor-string)

- Source: https://github.com/veiset/poe-vendor-string
- Used for: Regex string generator tokens powering the regex tab.
- Data synced into `src/shared/data/regex/vendor/`

### RePoE map modifiers

- Scalpel matches the [RePoE modifier data](https://repoe-fork.github.io/) to poe.re modifier IDs to display base map bonuses. The bundled table is `src/shared/data/regex/map-rewards.json`.

### ExileData waystone modifiers

- Scalpel matches [ExileData PoE2 modifiers](https://docs.exiledata.dev/downloads) to poe2.re affixes to display base waystone bonuses. The bundled table is `src/shared/data/regex/waystone-rewards.json`. Scalpel assigns its own danger estimates.

### poe.ninja

- Source: https://poe.ninja
- Used for: Real-time item price & build data
- Data is cached locally

### wraeclast.cards

- Source: https://wraeclast.cards
- Used for: Divination card drop weights powering the Div Card Explorer's map EV
- Community stacked-deck tracker data, reconciled against the fateweaver
  datamine (https://github.com/navali-creations), regenerated daily
- Bundled snapshot in `src/shared/data/economy/div-card-weights.json`, refreshed
  at runtime from `/data/drop-rates/`

### Exiled Exchange 2 (kvan7/exiled-exchange-2)

- Source: https://github.com/Kvan7/Exiled-Exchange-2
- Used for: Aggregated PoE2 ninja price data, fetched at runtime from EE2's CDN-cached proxy
- Operator: Keith Van (@kvan7) -- single endpoint replacing 13 parallel ninja calls

### Path of Exile (Grinding Gear Games)

- Trade API: https://www.pathofexile.com/api/trade
- Item artwork: https://web.poecdn.com
- Socket art: `packages/stream-viewer/src/assets/item-frame/socket-empty.webp`, from the game's UI art
- Used for: Trade search, item/card artwork

---

## Other Data

### Maps of Exile (deathbeam/maps-of-exile)

- Source: https://github.com/deathbeam/maps-of-exile
- License: MIT
- Files: `src/shared/data/economy/div-cards.json`, `div-maps.json`, `div-globals.json`

### Item mod data of Scalpel Trade

- Files: `mod-pools-poe1.json`, `mod-pools-poe2.json`, built every day by `scripts/build-mod-pools.mjs` and
  published on the branch `mod-data` of this repository, where the extension downloads them. The extension ships the
  license texts in its own `packages/trade-extension/public/THIRD-PARTY-NOTICES.txt`.
- RePoE-fork: mods, base items, stat translations and crafting. Source: https://repoe-fork.github.io/. License: MIT
- Path of Building Community: uniques, and the trade site's id of each stat. Sources:
  https://github.com/PathOfBuildingCommunity/PathOfBuilding and
  https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2. License: MIT
- pathofexile.com: the stat list of the trade site, from its public API (`/api/trade/data/stats`,
  `/api/trade2/data/stats`). The build saves it on `mod-data` too, for a later build that the site refuses.
- Sidekick (Sidekick-Poe/Sidekick): the item categories of the trade site, and its stat list when the build can't reach
  the site. Source: https://github.com/Sidekick-Poe/Sidekick. License: MIT
- poedb.tw and poe2db.tw: which item classes can have the mods that have no spawn weights
  (`scripts/mod-pools/slots.json`), and which uniques a Vaal Cultivation Orb can put which mods on
  (`scripts/mod-pools/cultivated.json`). Both were read once, on 2026-12-27. Only these facts are used, none of the text.

### Path of Building Community, PoE2 (PathOfBuildingCommunity/PathOfBuilding-PoE2)

- Source: https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2
- License: MIT
- Files: `packages/stream-viewer/src/assets/item-frame/` (item tooltip header and separator art)
- Also: the passive tree data (`TreeData/<version>/tree.json`) that `packages/stream-viewer/scripts/sync-tree.mjs`
  trims and hosts on live.scalpel.fourth.party for Scalpel Stream's Tree tab

### PoB Redux (juddisjudd/pob-redux)

- Source: https://github.com/juddisjudd/pob-redux
- License: MIT, Copyright (c) 2026 Judd (full text in `packages/stream-viewer/src/tree/LICENSE-pob-redux.txt`)
- Files: `packages/stream-viewer/src/tree/` (passive tree model, scene and WebGL renderer, ported to the stream viewer),
  `packages/stream-viewer/src/assets/pob-redux-logo.png` (its icon, for the credit on the tree)
- Also: its published passive tree art, hosted on live.scalpel.fourth.party by the same script. The art is Grinding
  Gear Games'.

### Path of Exile 2 passive tree export (grindinggear/poe2-skilltree-export)

- Source: https://github.com/grindinggear/poe2-skilltree-export (Grinding Gear Games' official data export)
- License: none stated
- Files: `src/shared/data/stream/keystones-poe2.json` (keystone names and stat lines)

### Awakened PoE Trade (SnosMe/awakened-poe-trade)

- Source: https://github.com/SnosMe/awakened-poe-trade
- License: MIT
- Files: `src/shared/data/items/related-items.json`

### Better Trading (exile-center/better-trading)

- Source: https://github.com/exile-center/better-trading
- License: MIT, Copyright (c) 2026 Exile Center
- Files: `packages/trade-extension/src/assets/folder-icons/` (bookmark folder icons; full license text in
  `LICENSE-better-trading.md` there). The trade extension's bookmark backup format and its sidebar
  behavior are ported from Better Trading by intent. The built extension ships those icons
  (`folder-icons/*.png`) and carries this credit and the MIT text in its own
  `THIRD-PARTY-NOTICES.txt` (`packages/trade-extension/public/`), together with the notices for the
  packages it bundles (React, zustand, IconPark).

---

## Features Stolen With Permission

### Hinekora (navali-creations/hinekora)

- Source: https://github.com/navali-creations/hinekora/
- License: AGPL-3.0
- Feature Stolen: Mirroring on screen elements as video for overlaying cooldown skills
  
---

## npm Dependencies

---

## @electron/get@2.0.3

- License: MIT
- Copyright: Samuel Attard

---

## @sindresorhus/is@4.6.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## @szmarczak/http-timer@4.0.6

- License: MIT
- Copyright: Szymon Marczak

---

## @types/cacheable-request@6.0.3

- License: MIT
- Copyright: Unknown

---

## @types/http-cache-semantics@4.2.0

- License: MIT
- Copyright: Unknown

---

## @types/keyv@3.1.4

- License: MIT
- Copyright: Unknown

---

## @types/node@20.19.37

- License: MIT
- Copyright: Unknown

---

## @types/responselike@1.0.3

- License: MIT
- Copyright: Unknown

---

## @types/yauzl@2.10.3

- License: MIT
- Copyright: Unknown

---

## ajv-formats@2.1.1

- License: MIT
- Copyright: Evgeny Poberezkin

---

## ajv@8.18.0

- License: MIT
- Copyright: Evgeny Poberezkin

---

## atomically@1.7.0

- License: MIT
- Copyright: Fabio Spampinato <spampinabio@gmail.com>

---

## boolean@3.2.0

- License: MIT
- Copyright: Unknown

---

## buffer-crc32@0.2.13

- License: MIT
- Copyright: Brian J. Brennan <brianloveswords@gmail.com>

---

## cacheable-lookup@5.0.4

- License: MIT
- Copyright: Szymon Marczak

---

## cacheable-request@7.0.4

- License: MIT
- Copyright: Luke Childs <lukechilds123@gmail.com>

---

## clone-response@1.0.3

- License: MIT
- Copyright: Luke Childs <lukechilds123@gmail.com>

---

## conf@10.2.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## debounce-fn@4.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## debug@4.4.3

- License: MIT
- Copyright: Josh Junon

---

## decompress-response@6.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## defer-to-connect@2.0.1

- License: MIT
- Copyright: Szymon Marczak

---

## define-data-property@1.1.4

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## define-properties@1.2.1

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## detect-node@2.1.0

- License: MIT
- Copyright: Ilya Kantor

---

## dot-prop@6.0.1

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## electron-overlay-window@4.0.2

- License: MIT
- Copyright: Alexander Drozdov

---

## electron-store@8.2.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## electron@32.3.3

- License: MIT
- Copyright: Electron Community

---

## end-of-stream@1.4.5

- License: MIT
- Copyright: Mathias Buus <mathiasbuus@gmail.com>

---

## env-paths@2.2.1

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## es-define-property@1.0.1

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## es-errors@1.3.0

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## es6-error@4.1.1

- License: MIT
- Copyright: Ben Youngblood

---

## escape-string-regexp@4.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## extract-zip@2.0.1

- License: BSD-2-Clause
- Copyright: max ogden

---

## fast-deep-equal@3.1.3

- License: MIT
- Copyright: Evgeny Poberezkin

---

## fast-uri@3.1.0

- License: BSD-3-Clause
- Copyright: Vincent Le Goff <vince.legoff@gmail.com>

---

## fd-slicer@1.1.0

- License: MIT
- Copyright: Andrew Kelley <superjoe30@gmail.com>

---

## find-up@3.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## fs-extra@8.1.0

- License: MIT
- Copyright: JP Richardson <jprichardson@gmail.com>

---

## get-stream@5.2.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## global-agent@3.0.0

- License: BSD-3-Clause
- Copyright: Gajus Kuizinas <gajus@gajus.com>

---

## globalthis@1.0.4

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## gopd@1.2.0

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## got@11.8.6

- License: MIT
- Copyright: Unknown

---

## graceful-fs@4.2.11

- License: ISC
- Copyright: Unknown

---

## has-property-descriptors@1.0.2

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## http-cache-semantics@4.2.0

- License: BSD-2-Clause
- Copyright: Kornel Lesiński <npms2@geekhood.net>

---

## http2-wrapper@1.0.3

- License: MIT
- Copyright: Szymon Marczak

---

## is-obj@2.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## json-buffer@3.0.1

- License: MIT
- Copyright: Dominic Tarr <dominic.tarr@gmail.com>

---

## json-schema-traverse@1.0.0

- License: MIT
- Copyright: Evgeny Poberezkin

---

## json-schema-typed@7.0.3

- License: BSD-2-Clause
- Copyright: Unknown

---

## json-stringify-safe@5.0.1

- License: ISC
- Copyright: Isaac Z. Schlueter <i@izs.me>

---

## jsonfile@4.0.0

- License: MIT
- Copyright: JP Richardson <jprichardson@gmail.com>

---

## keyv@4.5.4

- License: MIT
- Copyright: Jared Wray <me@jaredwray.com>

---

## locate-path@3.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## lowercase-keys@2.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## matcher@3.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## mimic-fn@2.1.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## mimic-fn@3.1.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## mimic-response@1.0.1

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## mimic-response@3.1.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## ms@2.1.3

- License: MIT
- Copyright: Unknown

---

## node-gyp-build@4.8.4

- License: MIT
- Copyright: Mathias Buus

---

## normalize-url@6.1.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## object-keys@1.1.1

- License: MIT
- Copyright: Jordan Harband <ljharb@gmail.com>

---

## once@1.4.0

- License: ISC
- Copyright: Isaac Z. Schlueter <i@izs.me>

---

## onetime@5.1.2

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## p-cancelable@2.1.1

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## p-limit@2.3.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## p-locate@3.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## p-try@2.2.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## path-exists@3.0.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## pend@1.2.0

- License: MIT
- Copyright: Andrew Kelley <superjoe30@gmail.com>

---

## pkg-up@3.1.0

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## progress@2.0.3

- License: MIT
- Copyright: TJ Holowaychuk <tj@vision-media.ca>

---

## pump@3.0.4

- License: MIT
- Copyright: Mathias Buus Madsen <mathiasbuus@gmail.com>

---

## quick-lru@5.1.1

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## require-from-string@2.0.2

- License: MIT
- Copyright: Vsevolod Strukchinsky <floatdrop@gmail.com>

---

## resolve-alpn@1.2.1

- License: MIT
- Copyright: Szymon Marczak

---

## responselike@2.0.1

- License: MIT
- Copyright: lukechilds

---

## roarr@2.15.4

- License: BSD-3-Clause
- Copyright: Gajus Kuizinas <gajus@gajus.com>

---

## semver-compare@1.0.0

- License: MIT
- Copyright: James Halliday <mail@substack.net>

---

## semver@6.3.1

- License: ISC
- Copyright: GitHub Inc.

---

## semver@7.7.4

- License: ISC
- Copyright: GitHub Inc.

---

## serialize-error@7.0.1

- License: MIT
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## sprintf-js@1.1.3

- License: BSD-3-Clause
- Copyright: Alexandru Mărășteanu <hello@alexei.ro>

---

## sumchecker@3.0.1

- License: Apache-2.0
- Copyright: Mark Lee

---

## throttle-debounce@5.0.2

- License: MIT
- Copyright: Ivan Nikolić <niksy5@gmail.com>

---

## type-fest@0.13.1

- License: (MIT OR CC0-1.0)
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## type-fest@2.19.0

- License: (MIT OR CC0-1.0)
- Copyright: Sindre Sorhus <sindresorhus@gmail.com>

---

## uiohook-napi@1.5.4

- License: MIT
- Copyright: Alexander Drozdov

---

## undici-types@6.21.0

- License: MIT
- Copyright: Unknown

---

## universalify@0.1.2

- License: MIT
- Copyright: Ryan Zimmerman <opensrc@ryanzim.com>

---

## wrappy@1.0.2

- License: ISC
- Copyright: Isaac Z. Schlueter <i@izs.me>

---

## yauzl@2.10.0

- License: MIT
- Copyright: Josh Wolfe <thejoshwolfe@gmail.com>

---
