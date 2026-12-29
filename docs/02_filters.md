# Filter edits and sync

A local edit addresses blocks in the currently loaded file. An online update
can reorder or remove those blocks. For edits with a recorded intent,
Scalpel can look up the target again by tier tag.

## Moving a base type

The [move-item-tier handler](../src/main/handlers/editing.ts) checks the
current filter before capturing a snapshot. Keep that check even when the
renderer disables invalid destinations. A reload can leave the UI with
stale block indices.

When both blocks have tier tags, the handler records an
[intent](../src/main/filter/intents.ts) targeting the destination category
and tier. If the source can give up the base type, `move-basetype` records
the source category and tier too. Otherwise the handler records
`add-basetype` so replay leaves the source alone. A move involving an
untagged block lacks this replay record.

The UI's `batch-move-item-tier` handler calls the [writer](../src/main/filter/writer.ts)
once per base type that `planBatchMove` permits. Check this path with the
[tier move tests](../src/main/handlers/move-item-tier.test.ts).
The [plugin handler](../src/main/handlers/plugin-filter.ts) uses
`applyBaseTypeMoves` instead. Its [batch writer tests](../src/main/filter/writer-batch.test.ts)
cover moves that shift the lines of subsequent blocks.

## Merging an online update

The [overlay](../src/renderer/src/overlay/useFilterSync.ts) calls
`quick-update-filter` to finish a sync. [finishFilterSync](../src/main/filter-sync.ts)
applies a ready update through `applyUpstream`, which saves the baseline.
It then switches back to the local filter in game, even when there was
nothing to merge. Use [handleFilterEdit](../src/main/filter/sync-lock.ts)
for edits that rewrite the active filter so they respect the sync lock.

Both `applyUpstream` and the separate `merge-online-filter` handler in
[online sync](../src/main/handlers/online-sync.ts) rebuild the local copy
from the incoming file with the local name header. With no intents, they
overwrite the local copy directly.
**Unrecorded edits can be lost even when other edits replay successfully.**

Both paths call [intent replay](../src/main/filter/intent-replay.ts)
with `forceApply: true`. If upstream moved the same base type elsewhere,
replay attempts the player's move without prompting. Safety checks still
apply. The handlers return conflict descriptions in `unresolved`.
If a modified block fails validation, the selective writer keeps the raw
incoming block. The handlers count these fallbacks in `stats.skippedForValidity`.

## Focused checks

Use temporary filter fixtures for edits. Run the tests matching the change.
The replay and writer tests bypass the IPC handlers. When changing update
behavior, check both handlers as well.

```sh
npm test -- src/main/handlers/move-item-tier.test.ts
npm test -- src/main/filter/writer.test.ts src/main/filter/writer-batch.test.ts
npm test -- src/main/filter/intent-replay.test.ts src/main/filter/sync-property.test.ts
npm test -- src/main/filter-sync.test.ts src/main/handlers/online-sync.test.ts
```
