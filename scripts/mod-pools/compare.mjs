// Tells a broken source from a normal change, by comparing a data file with the last one.

/** How many of each a data file has. `shown` is the length of all the lists: of the bases, and of the uniques. */
function countsOf({ ids, sets, bases, uniques }) {
  const onBases = Object.values(bases).flatMap(([, rollable, ofUniques]) => [rollable, ofUniques])
  const onUniques = Object.values(uniques).flatMap((byBase) => Object.values(byBase))
  return {
    ids: ids.length,
    bases: Object.keys(bases).length,
    uniques: Object.keys(uniques).length,
    shown: [...onBases, ...onUniques].reduce((sum, set) => sum + sets[set].length, 0),
  }
}

/**
 * Compares with the last file: `{problems, warnings}`, one line for each count that is much lower.
 *
 * Over 10% fewer stats, bases or uniques is a problem. `shown` can fall by more than that without one, as it did by 20% on
 * 2026-12-20, when Path of Building caught up with PoE2 1.0: a new mod shows on every base until something says where it
 * goes. So over 10% there is a warning, and over half gone is a problem.
 */
export function findLosses(last, next) {
  const before = countsOf(last)
  const after = countsOf(next)
  const lower = Object.keys(before).filter((kind) => after[kind] * 10 < before[kind] * 9)
  const isProblem = (kind) => kind !== 'shown' || after[kind] * 2 < before[kind]
  const lines = (kinds) => kinds.map((kind) => `${kind}: ${before[kind]} last time, ${after[kind]} now`)
  return { problems: lines(lower.filter(isProblem)), warnings: lines(lower.filter((kind) => !isProblem(kind))) }
}
