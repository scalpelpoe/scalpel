// Reads site-checked.json: what searches on the trade site say of the stats that the data leaves open.

import { categoryLeaves } from './categories.mjs'

/**
 * Applies the table to the stats that are open without it: unexplained, or in doubt. `none` maps ids to their reason,
 * `on` maps ids to `{leaves, bases, uniques}`, and `settled` are the ids that are no longer in doubt. `conflicts` has the
 * ids of `none` that the data puts on an item, and `outdated` those of the table that need no search. `unknown` has the
 * names that mean nothing today, as [id, name]: an id with no other name stays open. `isOnSome` tells whether an item has
 * a stat, `isDisproved` whether a search keeps it off one, and `isNew` whether it or one of its mods came after the
 * searches, so that `none` says nothing of it.
 */
export function readChecked(openIds, { isOnSome, isDisproved, isNew }, { game, uniques, baseItems, checked }) {
  const { league, date, none, on, settled } = checked
  const open = new Set(openIds)
  const uniqueNames = new Set(uniques.map(({ name }) => name))
  const baseNames = new Set(Object.values(baseItems).map(({ name }) => name))
  const isKnown = (name) => categoryLeaves(game, name).length || baseNames.has(name) || uniqueNames.has(name)
  const unknown = Object.entries(on).flatMap(([id, names]) =>
    names.filter((name) => !isKnown(name)).map((name) => [id, name]),
  )
  const places = Object.entries(on).flatMap(([id, names]) => {
    const listed = names.filter(isKnown)
    if (!listed.length) return []
    const place = [
      id,
      {
        leaves: listed.flatMap((name) => categoryLeaves(game, name)),
        bases: listed.filter((name) => baseNames.has(name)),
        uniques: listed.filter((name) => uniqueNames.has(name)),
      },
    ]
    return [place]
  })
  const reason = { reason: 'legacy', why: `No item in ${league} has it (checked ${date})` }
  const isSettled = (id) => open.has(id) && isOnSome(id)
  return {
    none: new Map(none.filter((id) => open.has(id) && !isOnSome(id) && !isNew(id)).map((id) => [id, reason])),
    on: new Map(places.filter(([id]) => open.has(id))),
    settled: settled.filter(isSettled),
    conflicts: none.filter(isOnSome),
    unknown,
    outdated: [
      ...none.filter((id) => !open.has(id) && !isOnSome(id) && !isDisproved(id)),
      ...Object.keys(on).filter((id) => !open.has(id)),
      ...settled.filter((id) => !isSettled(id)),
    ].sort(),
  }
}
