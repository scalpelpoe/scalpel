// The tier files of a build. Each publish replaces the whole branch, so to keep the last ones is to write them again.

import { createHash } from 'node:crypto'
import { GAMES, TIERS_MANIFEST, tiersFile } from './last.mjs'
import { findTierLosses, TIERS_SCHEMA } from './tiers.mjs'

/**
 * `built`: `{poe1, poe2}`, each the new file of a game or the Error that kept it from being made. `last`: the same of the
 * build before, undefined where there is none. A problem in one game keeps the last files of both. `force` takes a loss.
 *
 * @returns {{files: Map<string, string>, problems: string[], taken: string[]}} what to write, by name, what is wrong, and
 *   the losses that `force` took
 */
export function tierFiles(built, last, { force = false } = {}) {
  const errors = []
  const losses = []
  for (const game of GAMES) {
    if (built[game] instanceof Error) errors.push(`${game}: ${built[game].message}`)
    else losses.push(...findTierLosses(last[game], built[game]).map((loss) => `${game} ${loss}`))
  }
  const problems = force ? errors : [...errors, ...losses]

  const files = new Map()
  const perGameHash = {}
  for (const game of GAMES) {
    const file = problems.length ? last[game] : built[game]
    if (!file) continue
    const content = `${JSON.stringify(file)}\n`
    files.set(tiersFile(game), content)
    perGameHash[game] = createHash('sha256').update(content).digest('hex')
  }
  if (files.size) {
    files.set(TIERS_MANIFEST, `${JSON.stringify({ schemaVersion: TIERS_SCHEMA, perGameHash }, null, 2)}\n`)
  }
  return { files, problems, taken: force ? losses : [] }
}
