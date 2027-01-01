import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { STACK_FAMILY } from '@shared/stack-tiers'
import type { Intent, IntentLog, MoveBaseTypePayload } from './intents'

let currentFilterPath: string | null = null
let currentLog: IntentLog = { filterName: '', intents: [] }

function getIntentsDir(): string {
  const dir = join(app.getPath('userData'), 'intents')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function filterHash(filterPath: string): string {
  return createHash('md5').update(filterPath).digest('hex')
}

function getIntentFilePath(filterPath: string): string {
  return join(getIntentsDir(), `${filterHash(filterPath)}.json`)
}

export function loadIntents(filterPath: string, filterName: string): void {
  currentFilterPath = filterPath
  const filePath = getIntentFilePath(filterPath)
  if (existsSync(filePath)) {
    try {
      const data = JSON.parse(readFileSync(filePath, 'utf-8'))
      currentLog = data as IntentLog
    } catch {
      currentLog = { filterName, intents: [] }
    }
  } else {
    currentLog = { filterName, intents: [] }
  }
}

export function getIntents(): IntentLog {
  return currentLog
}

export function record(intent: Intent): void {
  // The file is the record of the player's stack sizes: a logged edit could
  // bring one back after an undo.
  if (intent.target.typePath.startsWith(`${STACK_FAMILY}->`)) return
  currentLog.intents.push(intent)
  compact()
  persist()
}

export function clearIntents(): void {
  currentLog.intents = []
  persist()
}

export function resetIntents(): void {
  currentFilterPath = null
  currentLog = { filterName: '', intents: [] }
}

export function hasIntentLog(filterPath: string): boolean {
  return existsSync(getIntentFilePath(filterPath))
}

function persist(): void {
  if (!currentFilterPath) return
  const filePath = getIntentFilePath(currentFilterPath)
  writeFileSync(filePath, JSON.stringify(currentLog, null, 2), 'utf-8')
}

function compact(): void {
  currentLog.intents = compactIntents(currentLog.intents)
}

type Tier = Intent['target']

const sameTier = (a: Tier, b: Tier): boolean => a.typePath === b.typePath && a.tier === b.tier

/** The tier a move took its base from. Logs written before the family was
 *  recorded only ever moved a base within one. */
function moveSource(move: Intent): Tier {
  const { fromTier, fromTypePath } = move.payload as MoveBaseTypePayload
  return { typePath: fromTypePath ?? move.target.typePath, tier: fromTier }
}

/** The tier an intent takes `value` out of, if it does. */
function tierLeft(intent: Intent, value: string): Tier | null {
  if (intent.type !== 'move-basetype' && intent.type !== 'remove-basetype') return null
  if ((intent.payload as MoveBaseTypePayload).value !== value) return null
  return intent.type === 'move-basetype' ? moveSource(intent) : intent.target
}

/** The tier an intent puts `value` into, if it does. */
function tierEntered(intent: Intent, value: string): Tier | null {
  if (intent.type !== 'move-basetype' && intent.type !== 'add-basetype') return null
  return (intent.payload as MoveBaseTypePayload).value === value ? intent.target : null
}

/** The moves and additions that left `value` in `tier`, where it still is. A
 *  base can sit in several tiers at once, so its name alone does not say which
 *  earlier edit a new one follows on from. */
function arrivals(log: Intent[], value: string, tier: Tier): Intent[] {
  let here: Intent[] = []
  for (const intent of log) {
    const left = tierLeft(intent, value)
    const entered = tierEntered(intent, value)
    if (left && sameTier(left, tier)) here = []
    if (entered && sameTier(entered, tier)) here.push(intent)
  }
  return here
}

/** Whether a later edit took `value` out of, or put it back into, the tier this
 *  move emptied. Replaying the move after that edit would undo it. */
function sourceTouchedSince(log: Intent[], move: Intent, value: string): boolean {
  const home = moveSource(move)
  return log.slice(log.indexOf(move) + 1).some((i) => {
    const touched = [tierLeft(i, value), tierEntered(i, value)]
    return touched.some((t) => t !== null && sameTier(t, home))
  })
}

/** Collapse superseded intents. Pure -- exported for tests. */
export function compactIntents(intents: Intent[]): Intent[] {
  const compacted: Intent[] = []

  // Process in timestamp order
  const sorted = [...intents].sort((a, b) => a.timestamp - b.timestamp)

  for (const intent of sorted) {
    if (intent.type === 'move-basetype') {
      const { value } = intent.payload as MoveBaseTypePayload
      const source = moveSource(intent)
      const earlier = arrivals(compacted, value, source)
      if (earlier.length === 0) {
        // Nothing logged put the base here, so a removal from this tier is out of date.
        const removalIdx = compacted.findIndex((i) => {
          const left = i.type === 'remove-basetype' ? tierLeft(i, value) : null
          return left !== null && sameTier(left, source)
        })
        if (removalIdx !== -1) compacted.splice(removalIdx, 1)
        compacted.push(intent)
        continue
      }
      const [prior] = earlier
      const { alreadyNamed } = prior.payload as MoveBaseTypePayload
      // Joining the two edits into one is only right when the first is all that
      // put the base here: a copy that was here anyway has to be moved as well.
      if (
        earlier.length > 1 ||
        alreadyNamed ||
        (prior.type === 'move-basetype' && sourceTouchedSince(compacted, prior, value))
      ) {
        compacted.push(intent)
        continue
      }
      compacted.splice(compacted.indexOf(prior), 1)
      if (prior.type === 'add-basetype') {
        // The add just changes destination. Any removal recorded alongside it still stands.
        compacted.push({ ...intent, type: 'add-basetype' })
        continue
      }
      const home = moveSource(prior)
      // Back where it started: the moves cancel out.
      if (sameTier(home, intent.target)) continue
      compacted.push({ ...intent, payload: { ...intent.payload, fromTier: home.tier, fromTypePath: home.typePath } })
    } else if (intent.type === 'remove-basetype') {
      const p = intent.payload as import('./intents').RemoveBaseTypePayload
      // The online filter still names a base that was moved here in its first tier,
      // so that is where the removal has to happen as well.
      for (const prior of arrivals(compacted, p.value, intent.target)) {
        if (prior.type !== 'move-basetype') continue
        compacted[compacted.indexOf(prior)] = {
          type: 'remove-basetype',
          target: moveSource(prior),
          payload: { value: p.value },
          timestamp: prior.timestamp,
        }
      }
      // Same base out of the same tier: keep the latest.
      const key = `${intent.target.typePath}/${intent.target.tier}/${p.value}`
      const priorIdx = compacted.findIndex((i) => {
        if (i.type !== 'remove-basetype') return false
        const ip = i.payload as import('./intents').RemoveBaseTypePayload
        return `${i.target.typePath}/${i.target.tier}/${ip.value}` === key
      })
      if (priorIdx !== -1) compacted.splice(priorIdx, 1)
      compacted.push(intent)
    } else if (intent.type === 'add-basetype') {
      const p = intent.payload as import('./intents').AddBaseTypePayload
      // Same base into the same tier twice, without it leaving in between: keep one.
      const prior = arrivals(compacted, p.value, intent.target).find((i) => i.type === 'add-basetype')
      if (prior && p.alreadyNamed) continue
      if (prior) compacted.splice(compacted.indexOf(prior), 1)
      compacted.push(intent)
    } else if (intent.type === 'set-visibility') {
      // Same target: keep latest
      const key = `${intent.target.typePath}/${intent.target.tier}`
      const priorIdx = compacted.findIndex(
        (i) => i.type === 'set-visibility' && `${i.target.typePath}/${i.target.tier}` === key,
      )
      if (priorIdx !== -1) compacted.splice(priorIdx, 1)
      compacted.push(intent)
    } else if (intent.type === 'set-threshold') {
      const p = intent.payload as import('./intents').SetThresholdPayload
      const key = `${intent.target.typePath}/${intent.target.tier}/${p.condition}`
      const priorIdx = compacted.findIndex((i) => {
        if (i.type !== 'set-threshold') return false
        const ip = i.payload as import('./intents').SetThresholdPayload
        return `${i.target.typePath}/${i.target.tier}/${ip.condition}` === key
      })
      if (priorIdx !== -1) compacted.splice(priorIdx, 1)
      compacted.push(intent)
    } else if (intent.type === 'set-action') {
      const p = intent.payload as import('./intents').SetActionPayload
      const key = `${intent.target.typePath}/${intent.target.tier}/${p.action}`
      const priorIdx = compacted.findIndex((i) => {
        if (i.type !== 'set-action') return false
        const ip = i.payload as import('./intents').SetActionPayload
        return `${i.target.typePath}/${i.target.tier}/${ip.action}` === key
      })
      if (priorIdx !== -1) compacted.splice(priorIdx, 1)
      compacted.push(intent)
    }
  }

  return compacted
}
