# Glossary

## Games and items

- **Game variant** (`poeVersion`). [GameVariant](../src/shared/contracts/game-variant.ts)
  identifies Path of Exile (`1`) or Path of Exile 2 (`2`). Patch numbers are separate.
- **League**. A game environment with its own economy. Prices for the same
  item can differ between leagues.
- **Base type**. The underlying kind of item, independent of the modifiers on it.
- **Mod**. A modifier on an item, such as a prefix, suffix, or implicit.
- **Tier**. In the filter editor, a group of items that receive similar
  treatment. In an item description, a rank indicating a mod's strength.
  Moving an item between filter tiers changes how the filter treats it.

## Loot filters

- **Loot filter**. A file that controls which drops appear and how the
  game presents them. Scalpel's [FilterFile](../src/shared/contracts/items.ts)
  keeps ordered blocks alongside the original lines and line ending style.
- **Block**. One rule in a filter. Conditions decide which items match.
  Visibility is `Show`, `Hide`, or `Minimal`. Actions control presentation,
  such as text color or sound. `Continue` lets later rules run after a match.
- **FilterBlade**. An external loot filter editor. Scalpel can recognize
  its tier tags in filter comments.
- **Tier tag**. A `typePath` and `tier` identifying a group within a
  category. A block's position can change between filter versions.
- **Intent**. A [recorded edit](../src/main/filter/intents.ts) targeting a
  tier tag. Scalpel can [replay the edit](02_filters.md) when the online
  filter changes.
