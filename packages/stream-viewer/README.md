# @scalpel/stream-viewer

What viewers see of Scalpel Stream: a PoE2 streamer's equipped gear, skills, jewels and passive tree, published by Scalpel through `scalpel-stream-api`.

It builds two targets from one set of components:
- **Twitch extension** (`dist/extension/`), with four pages:
  - `video_overlay.html`: a GEAR tab on the player's left edge that slides the panel out;
  - `mobile.html`;
  - `panel.html`: a compact list under the player, also shown while offline;
  - `config.html`: the broadcaster pastes the pairing code from Scalpel here.
- **Public site** (`dist/web/`) for `live.scalpel.fourth.party`:
  - `/<channel>`: the gear page;
  - `/<channel>/obs?layout=compact|full`: a transparent OBS browser source.

## Develop

- **Storybook:** `npm run storybook` at the repo root. The stories live in `src/stories`. `RealCharacter` runs a real poe.ninja capture through Scalpel's normalizer and tier badges.
- **Overlay demo:** `npm run dev:web:local`, then open `http://localhost:5188/demo.html?id=<profile id>`. It runs the real video overlay over a stand-in stream, with a profile from the local API. The builds leave it out.
- **Tests:** they run with the root suite (`npm test`), or on their own with `npx vitest run packages/stream-viewer`.
- **Typecheck:** covered by the root `npm run typecheck`.
- **Local API:** set `VITE_STREAM_API=http://127.0.0.1:8787` to point at `wrangler dev` of scalpel-stream-api.

## Passive tree

The Tree tab draws from files on the public site, so the Twitch extension and the Scalpel app need no update when GGG changes the tree or adds an ascendancy.

After such a patch, once PoB Redux has published art for the new tree version:

```
npm run sync:tree --prefix packages/stream-viewer
npm run build:web --prefix packages/stream-viewer
```

Then deploy the public site. `sync:tree` writes the gitignored `web/public/tree/` (about 25 MB, of which a viewer downloads well under 1 MB to see the whole tree). `build:web` stops if the folder is missing, because a deploy without it would remove the hosted files. Run `sync:tree` before Storybook to see the tree stories.

The class portraits and keystone icons are cut from the same art and listed in `index.json`. Don't load them from `assets.poe.ninja`: it answers 403 to requests from other sites. The keystone icon address in a snapshot only names the icon.

The streamer's app sends GGG's raw node and class ids and never looks them up. `src/tree/gl.ts` stays close to PoB Redux's copy so it can be synced again.

## Build

```
npm run build:extension --prefix packages/stream-viewer
npm run build:web --prefix packages/stream-viewer
```

The extension build is unminified with relative paths, because Twitch review wants readable JS and serves the zip from a CDN path. Each page loads the Twitch helper as its first script.

## Release

- **Twitch:**
  1. Zip the contents of `dist/extension/` (not the folder itself).
  2. Upload it as a new version in the Twitch developer console.
  3. Set the view paths: overlay `video_overlay.html`, mobile `mobile.html`, panel `panel.html` (height 500), config `config.html`.
  4. Allowlist fetch `https://api.scalpel.fourth.party` and `https://live.scalpel.fourth.party` (passive tree), and images `https://web.poecdn.com` and `https://live.scalpel.fourth.party` (class portraits and keystone icons).
- **Public site:** `npx wrangler deploy` from this folder deploys `dist/web` as the `scalpel-stream-live` Worker (static assets with SPA fallback). Then add the `live.scalpel.fourth.party` custom domain.
