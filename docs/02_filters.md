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

## Added stack sizes (PoE2)

FilterBlade doesn't tier regular PoE2 currency by stack size, so Scalpel can add
those blocks itself. Each block covers one currency and one size, and its tag
starts with `currency->scalpelstacks->`. Use `isStackTier` to recognize one.

In **Set tiers by stack size**, set **Hide stacks up to** to 1 and choose
**Apply** to hide singles. Add a tier at 10 to highlight stacks of 10 or
more. Stacks of 2–9 still follow the filter. To remove the limit, select
the hidden range and click its ×.

The optional `small` tier uses `StackSize < limit + 1`. It has no look
and can meet a larger tier at the same boundary. Only the larger tier
moves when that boundary is dragged. The limit is edited separately.

[stack-tiers.ts](../src/main/filter/stack-tiers.ts) puts a block directly above
the first block that would catch the currency at that size, at any area level.
That keeps larger sizes above smaller ones and works around FilterBlade's own
stack rules.

The local file is the record of these blocks. The intent recorder ignores them,
because undo and version restore rewrite the file but not the intent log. Both
sync paths read them from the old local copy and call `carryStackTiers` after
the replay. A block with a style tag such as `!currency_b` takes the new
version's style for that tier. A custom style has no tag and stays as it is.

Any edit that moves a base type or a threshold must call `settleStackFile` after
the write. The currency's new tier can sit above its added sizes and win over
them. Settling only moves the blocks that stopped working.

Never add another currency to one of these blocks.

A size can't be larger than the currency's largest stack. `maxStackOf` takes that
from the copied text. Text copied in a currency tab gives the tab's limit instead,
so it then uses `stack-sizes-poe2.json`. After a patch adds currency, run
`node scripts/build-poe2-stack-sizes.js`.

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
npm test -- src/main/filter/stack-tiers.test.ts src/main/handlers/stack-tiers.test.ts
```
