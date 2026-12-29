# Architecture

The renderer owns the UI. The Electron main process owns access to files,
windows, and native integrations. Preload exposes a small API between them.
Shared contracts are available to both sides without importing either process.

## Follow a tier move through IPC

1. [TierNavigator](../src/renderer/src/features/filter/TierNavigator.tsx)
   calls `window.api.moveItemTier` with the base type, source and destination
   block indices, and the item serialized as JSON.
2. [Preload](../src/preload/index.ts) exposes `api` through `contextBridge`.
   The method invokes `move-item-tier`, listed in the
   [IPC channel definitions](../src/shared/contracts/ipc.ts). Preload and
   the handler each use a string literal here. Keep both in sync with the
   registry when renaming the channel.
3. The [editing handler](../src/main/handlers/editing.ts) checks the request
   against the current filter. If the filter changed while the menu was
   open, the main process can refuse a move the UI still offers.
4. After a successful write, the handler reloads the filter and reevaluates
   the supplied item. Reloading the filter in the game is a separate step
   controlled by `reloadOnSave`.

The [renderer tests](../src/renderer/src/features/filter/TierNavigator.test.tsx)
cover tier choices and the Hide action. The [handler tests](../src/main/handlers/move-item-tier.test.ts)
call the handler directly. Neither exercises the move through preload.
Check the argument order and return value at both ends. Swapping the two
numeric block indices still passes type checking.

See [Filter edits and sync](02_filters.md) for how local changes survive updates.

## Where differences belong

- **Game-specific UI**. Use [game features](../src/shared/game-features.ts)
  for capabilities such as Dust Explorer. For optional values such as an
  item's dust yield, the main process can omit the data and the renderer
  can show it when available.
- **Desktop behavior**. Use [desktop policy](../src/main/desktop/README.md)
  for focus, capture, and game bounds. Screen coordinates here use Electron
  device-independent pixels. Game-local positions are relative to the game
  bounds. Native integrations live in [platform](../packages/platform/README.md).
