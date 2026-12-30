# PoE 2: Russian Text for Price Check

## Recommended approach

Fixing Price Check requires more than a word-for-word glossary. Scalpel needs to parse Russian item text and normalize it into the canonical fields and IDs used by the trade API.

1. Parse the Russian clipboard text. Normalize headers and item lines (item class, rarity, item level, requirements, quality, sockets, and flags) into the same internal fields used for English text.
2. Resolve each modifier line to its canonical stat ID from `/api/trade2/data/stats`. Extract numeric values separately from the text template, including multiple values and their order.
3. Send stat IDs and values to the API, not Russian or English labels. The trade website's display language should not affect the request.
4. Do not select the first match when one Russian line maps to multiple English stats. Use item class, base type, affix type, and surrounding lines to disambiguate.
5. Handle Russian inflection and plural forms, reordered numbers, `ё/е`, nonbreaking spaces, and decimal commas. Do not infer prefix or suffix from a word's position in a Russian item name: Russian names vary by grammatical gender and case.

## What the CSV contains

`poe2-ru-en-glossary.csv` was generated from LazyPoe2's `src/data/local/ru.json` snapshot: 3,617 name pairs and 5,336 Russian/English trade-string pairs. The `name` category includes base, item, modifier, and other names present in the source dictionary. The `trade_stat` category contains a Russian string and its English trade template. The `notes` field flags ambiguous mappings and placeholder-order differences when the source explicitly records them.

This is a useful starting set, but it is not a complete mod registry keyed by ID. The source is a localization dictionary for a parser; it does not guarantee a separate entry for every prefix/suffix tier in the current patch.

## Source of truth and expansion

- Pair the English and Russian `/api/trade2/data/stats` catalogs by stable ID. Treat those IDs and their metadata as authoritative for trade searches.
- Get English and Russian modifier records from RePoE by `mod_id`. Preserve `generation_type` (prefix, suffix, implicit, crafted, and others), related `stat_id` values, text templates, and data version.
- Cross-check the visible Russian wording and affix labels against [PoE2DB: Items](https://poe2db.tw/ru/Items). This is an index of categories and item pages, not one complete API-ID table.
- Use LazyPoe2, PathOfExile_Translated, poe2-translate, and ARPG Life dictionaries for terminology and cross-checking. If they disagree, current game data and trade IDs should take precedence over a hand-maintained glossary.
- Keep copied item text from the Russian client as test fixtures. The available `scalpel.log` does not confirm the reported failure: it contains no item price-check attempt.

## Why this affects Scalpel

Scalpel's current parser expects English headers such as `Item Class:` and `Rarity:`. If the Russian client copies localized text, the item may be rejected before a trade-site request is made. The developer therefore needs localized clipboard parsing and internal normalization; changing only the trade website's display language will not solve that. Confirming the specific failure requires item text copied from the Russian client.

## Sources

- [PoE2DB — Russian items](https://poe2db.tw/ru/Items)
- [LazyPoe2 — Russian game data documentation](https://github.com/andyanthoine/LazyPoe2/blob/main/docs/russian-game-data.md)
- [LazyPoe2 — `ru.json` data snapshot](https://github.com/andyanthoine/LazyPoe2/blob/main/src/data/local/ru.json)
- [PathOfExile_Translated](https://github.com/gw1108/PathOfExile_Translated)
- [poe2-translate](https://github.com/GreySiD/poe2-translate)
- [ARPG Life PoE, version 2.68.1](https://github.com/arpg-life-poe/arpg-life-poe/tree/v2.68.1)


