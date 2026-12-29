# Scalpel

Scalpel is an Electron overlay for Path of Exile 1 and 2. Players edit loot
filters, check prices, generate regex, and use other tools without leaving
the game.

## What makes Scalpel special?

- **Stay out of the player's way.** Players open Scalpel in the middle of
  gameplay. A missed keypress or an unexpected focus change can get a
  character killed.
- **Keep the overlay lightweight.** Scalpel shares CPU and GPU time with
  the game. Watch for polling, continuous repaints, and unnecessary IPC
  traffic, especially while the overlay is hidden.
- **One tool, two games.** Check both games when changing shared behavior.
  They differ in item data, mechanics, terminology, and available features.

## Terminology

**You** are the agent reading this file. **We** are the people building
Scalpel. The **user** or **player** is the person running Scalpel.

See the [glossary](docs/00_glossary.md) for domain terms such as block,
tier, and intent.

## Four ways to break Scalpel

1. **Steal focus.** A dialog can claim focus on open. A click-through
   annotation should leave input with the game. Check dismissal and focus
   restoration as well as opening.
2. **Interfere with input.** Respect the foreground window. Never send
   game macros or release keys in an unrelated application.
3. **Clobber the clipboard.** Preserve the player's original clipboard
   contents, including text and HTML. Account for overlapping operations
   and an initially empty clipboard.
4. **Corrupt a loot filter.** Preserve comments, formatting, line endings,
   and block order outside the requested edit. Recheck edits against the
   current filter in the main process before writing.

## Consider every platform

Scalpel supports Windows and Linux. macOS support is in alpha on Apple Silicon.

- Use `desktop` for game bounds, cursor operations, focus, and capture.
  Keep native integrations in `packages/platform`.
- Consider X11/XWayland and native Wayland. Preserve fallbacks when a
  desktop lacks a capability.
- Keep desktop-specific behavior in `packages/platform/src/linux/desktops`.
  Adapters cannot import one another. Code in `linux/common` cannot import
  `linux/desktops`, including its registry.
- Report which affected platforms you could verify and which remain untested.

## Where code lives

- `src/main` handles windows, hotkeys, game detection, filter operations, and IPC.
- `src/preload` exposes the IPC bridge as `window.api`.
- `src/renderer/src` contains the React overlay, settings, and feature panels.
- `src/shared` holds contracts, types, and logic used across processes.
- `src/plugin-sdk` provides the public SDK for plugin authors.
- `packages/platform` implements desktop and OS integrations.
- `packages/item-data` maps English item names to artwork URLs for both
  games. The app consumes a versioned tarball in `vendor/`. Editing the
  source JSON alone won't update the installed package.
- `packages/stream-contract` and `packages/stream-viewer` contain the
  Scalpel Stream protocol and viewer UI.
- `packages/trade-extension` contains the browser extension for the trade site.
- `messages` holds translations. `scripts` contains build, validation,
  and data synchronization tools.

Main and renderer communicate through preload. Neither may import the
other, and shared code may import neither. Use `@main`, `@renderer`, and
`@shared` for permitted imports across app areas. Keep plugin SDK imports
relative because the SDK builds separately.

Use the public `@scalpel/platform` entry point from the app.
Reserve `@platform/*` for package internals, including
desktop adapters importing shared layers. See [the import checks](scripts/check-import-aliases.mjs).

### Internal docs by area

Read the relevant guide before changing an area.

| Area | Read first |
| --- | --- |
| Architecture and IPC | [Glossary](docs/00_glossary.md), [Architecture](docs/01_architecture.md) |
| Loot filters and online sync | [Filter edits and sync](docs/02_filters.md) |
| Overlay focus, cursor, and coordinates | [Desktop policy](src/main/desktop/README.md) |
| Native backends and Linux adapters | [Platform](packages/platform/README.md) |
| Item data and validation | [Item data](packages/item-data/README.md) |
| Plugins and public APIs | [Plugin author guide](PLUGINS.md), [SDK](src/plugin-sdk/README.md) |
| Scalpel Stream | [Contract](packages/stream-contract/README.md), [Viewer](packages/stream-viewer/README.md) |
| Trade site integration | [Browser extension](packages/trade-extension/README.md) |
| Cheat sheet prefabs | [Prefab guide](cheat-sheet-prefabs/README.md) |

## Development

Use Node.js 22 and npm. See [Building from Source](README.md#building-from-source)
for setup.

- `npm ci` applies patches, rebuilds native modules, and generates translation bindings.
- `npm run dev` starts the Electron application in development mode.
- `npm run build` generates translations and internal assets before building the app.

Edit translation catalogs in `messages/`. Never edit generated files in
`src/shared/paraglide/`. After changing translations, run `npm run build:i18n`
before type checking or testing.

## Verifying

Run checks relevant to the change. Report what ran and what remains unverified.

- `npm test -- <path>` runs focused Vitest tests. Check that the intended
  tests ran. Vitest can exit successfully with no matching tests.
- `npm run lint` checks Biome rules and import boundaries.
- `npm run format:check` checks formatting without writing files.
- `npm run typecheck` checks all three TypeScript configurations.
- `npm run test:e2e` builds the app and runs Playwright tests.
- `npm run test:item-data` and `npm run verify:item-data` check item data.
- `npm run validate:premium-mods -- --require-verified` runs the premium
  mod validation used in CI.

For bug fixes, verify that the regression test catches the original failure.
Never weaken or skip tests to make a change pass. The [pre-commit hook](.husky/pre-commit)
regenerates translations, runs lint-staged and `tsc --noEmit`, then runs the
full Vitest suite. The hook checks only the default `tsconfig.json` and
skips the import checks. Run `npm run typecheck` and `npm run lint` for
the wider checks used in CI.

## Documentation

Keep the relevant guide in sync with behavior changes. Update the
[README](README.md) for user-facing features, requirements, and setup.
Prefer existing package guides for implementation details.

## Taste

- Use [game features](src/shared/game-features.ts) to gate UI by game.
  If the main process can omit unavailable data, render it when present.
- Keep IPC handlers thin. Put independently testable logic in domain modules.
- Look for an existing component, hook, or utility before adding one.
- Prefer inferred types and avoid `any`. Let Biome handle formatting.
- Derive values during render. Use effects to synchronize with external systems.
- Comment on constraints, external quirks, and decisions the code cannot explain.
