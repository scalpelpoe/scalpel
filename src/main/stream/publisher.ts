import { LIMITS, type Slot, type SnapshotItem, type StreamSnapshot, validateSnapshot } from '@scalpel/stream-contract'
import type { StreamPublisherStatus, StreamSettings } from '@shared/contracts/stream'
import { StreamApiError, type StreamClient } from './client'
import { snapshotLinks } from './links'
import { ninjaAccountKey } from '@shared/poe-account'
import {
  applyCapture,
  type CapturedItem,
  type CaptureTarget,
  gearCount,
  type LocalGear,
  type LocalGearStore,
} from './local-gear'
import { type PoeNinjaSource, type ProfileCharacter, SourceError } from './sources/poe-ninja'
import type { NinjaCharacter } from './sources/ninja-types'
import type { KeyedSource } from './sources/character-endpoint'

export type StreamPrefs = StreamSettings
export type PublisherStatus = StreamPublisherStatus

export interface PublisherDeps {
  source: PoeNinjaSource
  /** The source the streamer's key unlocks, or null without a key. When present it
   *  replaces `source` for the cycle: it reads the streamer's own account, needs no
   *  account name, and its gear never falls back to captures. */
  keyedSource?: () => Promise<KeyedSource | null>
  client: StreamClient
  /** Normalize + enrich a source character into a snapshot. `sourceKind` names a keyed source. */
  build: (
    raw: NinjaCharacter,
    hideCharacterName: boolean,
    sourceKind?: string,
  ) => { snapshot: StreamSnapshot; warnings: string[] }
  /** Gear captured with the slot hotkey: the gear source when poe.ninja has no character to give. */
  localGear: LocalGearStore
  /** Build a snapshot from the profile's character and its captured gear. */
  buildLocal: (who: ProfileCharacter, gear: LocalGear, hideCharacterName: boolean) => StreamSnapshot
  getPrefs: () => StreamPrefs
  getToken: () => Promise<string | null>
  /** True while PoE2 is running with Scalpel attached. */
  isGameActive: () => boolean
  onStatus: (status: PublisherStatus) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export const CHECK_INTERVAL_MS = 10 * 60 * 1000
export const MIN_PUSH_GAP_MS = 10 * 1000
export const MAX_BACKOFF_MS = 30 * 60 * 1000
export const PATCH_TTL_MS = 3 * 60 * 60 * 1000

interface Patch {
  slot: Slot
  item: SnapshotItem
  at: number
  /** Identity of the item the patch replaced; once the source shows something else there, it caught up. */
  replaced: string | null
}

function itemKey(item: SnapshotItem | undefined): string | null {
  if (!item) return null
  return [item.name, item.baseType, ...item.sections.flatMap((s) => s.lines.map((l) => l.text))].join('|')
}

const SNAPSHOT_HEADROOM_BYTES = 4096

function allItems(s: StreamSnapshot): SnapshotItem[] {
  return [
    ...(Object.values(s.equipment).filter(Boolean) as SnapshotItem[]),
    ...s.flasks,
    ...s.charms,
    ...s.jewels,
    ...s.other,
  ]
}

/** Shed optional detail until the serialized snapshot fits `maxBytes` (UTF-8 bytes, as the
 *  contract measures). Support cards go first, then gem cards, rune cards and finally price
 *  checks, the most valuable; within each class the largest goes first, and shedding stops as
 *  soon as it fits. Mutates in place, so callers pass their own clone. */
export function fitSnapshot(snapshot: StreamSnapshot, maxBytes: number): void {
  const size = (v: unknown): number => Buffer.byteLength(JSON.stringify(v), 'utf8')
  let estimate = size(snapshot)
  if (estimate <= maxBytes) return
  const items = allItems(snapshot)
  const carriers = (holders: Array<{ card?: unknown; priceCheck?: unknown }>, key: 'card' | 'priceCheck') =>
    holders
      .filter((h) => h[key])
      .map((h) => ({ bytes: size(h[key]) + key.length + 4, drop: () => void delete h[key] }))
      .sort((a, b) => b.bytes - a.bytes)
  const classes = [
    carriers(
      snapshot.skills.flatMap((s) => s.supports),
      'card',
    ),
    carriers(
      snapshot.skills.map((s) => s.gem),
      'card',
    ),
    carriers(
      items.flatMap((i) => i.sockets),
      'card',
    ),
    carriers(items, 'priceCheck'),
  ]
  // `bytes` includes the `,"key":` overhead, so the running estimate needs no re-stringify per drop.
  // Shed on the estimate, then confirm exactly; if the estimate was optimistic, keep shedding exactly.
  const queue = classes.flat()
  let next = 0
  while (next < queue.length && estimate > maxBytes) {
    const c = queue[next++]
    c.drop()
    estimate -= c.bytes
  }
  for (; next < queue.length && size(snapshot) > maxBytes; next++) queue[next].drop()
}

export interface Publisher {
  start(): void
  stop(): void
  /** Re-run now (settings changed, game attached). */
  refresh(): void
  /** Fetch and push even if nothing changed. */
  pushNow(): Promise<void>
  /** Show a hotkey-captured item in a slot until the source catches up. */
  applyPatch(slot: Slot, item: SnapshotItem): Promise<void>
  /** Publish a hotkey-captured item. With poe.ninja supplying the gear it is a slot patch
   *  (flasks and charms are ignored); otherwise it becomes the character's stored gear. */
  capture(target: CaptureTarget, captured: Omit<CapturedItem, 'atUtc'>): Promise<void>
  /** Forget the published character's captured gear. No-op while poe.ninja supplies the gear. */
  clearCaptured(): Promise<void>
  getStatus(): PublisherStatus
  /** The last source snapshot (unpatched), or null before the first publish. */
  currentSnapshot(): StreamSnapshot | null
}

export function createPublisher(deps: PublisherDeps): Publisher {
  const now = deps.now ?? Date.now
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))

  let status: PublisherStatus = {
    phase: 'off',
    character: null,
    lastPushUtc: null,
    sourceUpdatedUtc: null,
    version: null,
    error: null,
    warnings: [],
    patchedSlots: [],
    capturedGear: null,
  }
  let timer: unknown = null
  /** Every publish (cycles, forced pushes, hotkey patches) runs through one serial
   *  queue, so PUTs never overlap and each is built from the state current when it
   *  runs rather than when it was requested. */
  let tail: Promise<void> = Promise.resolve()
  /** A cycle queued but not started yet. Later requests fold into it (a forced
   *  request upgrades it) instead of stacking duplicate cycles. */
  let waiting: { force: boolean; done: Promise<void> } | null = null
  let failures = 0
  let lastPushAt = 0
  let lastPushed: { key: string; updatedUtc: string; hideName: boolean; links: string } | null = null
  /** The last source snapshot, unpatched, so patches can be re-applied without a refetch. */
  let base: StreamSnapshot | null = null
  let patches: Patch[] = []
  /** Set while the published gear comes from captures rather than poe.ninja. */
  let local: { key: string; who: ProfileCharacter } | null = null
  let stopped = true

  function update(next: Partial<PublisherStatus>): void {
    status = { ...status, ...next, patchedSlots: patches.map((p) => p.slot) }
    deps.onStatus(status)
  }

  function schedule(ms: number): void {
    if (timer !== null) clearTimer(timer)
    timer = stopped ? null : setTimer(() => void kick(false), ms)
  }

  /** The published patch list is always exactly the live patches. */
  function withPatches(snapshot: StreamSnapshot): StreamSnapshot {
    if (patches.length === 0) return snapshot.patches.length === 0 ? snapshot : { ...snapshot, patches: [] }
    const out: StreamSnapshot = structuredClone(snapshot)
    for (const p of patches) out.equipment[p.slot] = p.item
    out.patches = patches.map((p) => ({ slot: p.slot, atUtc: new Date(p.at).toISOString() }))
    out.publishedUtc = new Date(now()).toISOString()
    return out
  }

  /** Drop patches the source has caught up with, or that are too old to trust. */
  function prunePatches(fresh: StreamSnapshot): void {
    patches = patches.filter((p) => now() - p.at < PATCH_TTL_MS && itemKey(fresh.equipment[p.slot]) === p.replaced)
  }

  /** The pinned character, else the one the key's account is playing. */
  async function resolveKeyed(prefs: StreamPrefs, keyed: KeyedSource): Promise<ProfileCharacter> {
    const characters = await keyed.accountCharacters(prefs.poeAccount.trim())
    if (characters.length === 0) {
      throw new Error('Your Path of Exile account has no Path of Exile 2 characters yet.')
    }
    const pin = prefs.pinnedCharacter
    if (pin) {
      const pinned = characters.find((c) => c.name === pin.name)
      if (!pinned) throw new Error(`${pin.name} isn't on your account any more. Pick another character.`)
      return pinned
    }
    return characters.find((c) => c.isCurrent) ?? [...characters].sort((a, b) => (b.level ?? 0) - (a.level ?? 0))[0]
  }

  /** The pinned character, else the one poe.ninja marks current on the account's profile. */
  async function resolveCharacter(prefs: StreamPrefs): Promise<ProfileCharacter> {
    const account = prefs.poeAccount.trim()
    if (!account) {
      throw new Error('Enter your Path of Exile account (Name#1234) so Scalpel can find your characters on poe.ninja.')
    }
    if (!ninjaAccountKey(account))
      throw new Error(`${account} isn't a Path of Exile account. Accounts look like Name#1234.`)
    const characters = await deps.source.accountCharacters(account)
    if (characters.length === 0) {
      throw new Error(
        `poe.ninja has no profile for ${account} yet. It adds accounts that are on the ladder or have logged in on poe.ninja.`,
      )
    }
    const pin = prefs.pinnedCharacter
    if (pin) {
      const pinned = characters.find((c) => c.name === pin.name)
      if (!pinned)
        throw new Error(`${pin.name} isn't on ${account}'s poe.ninja profile any more. Pick another character.`)
      return pinned
    }
    const newest = [...characters].sort((a, b) => Date.parse(b.updatedUtc) - Date.parse(a.updatedUtc))[0]
    return characters.find((c) => c.isCurrent) ?? newest
  }

  async function push(unlinked: StreamSnapshot, profileId: string, token: string): Promise<void> {
    // Links come from the prefs current at push time, so a hotkey patch never republishes stale ones.
    // Clone so trimming never reaches the base snapshot or patch items the publisher retains.
    const snapshot: StreamSnapshot = structuredClone({ ...unlinked, links: snapshotLinks(deps.getPrefs()) })
    fitSnapshot(snapshot, LIMITS.snapshotBytes - SNAPSHOT_HEADROOM_BYTES)
    const check = validateSnapshot(snapshot)
    if (!check.ok) throw new Error(`Snapshot failed validation: ${check.issues.slice(0, 3).join('; ')}`)
    const wait = lastPushAt + MIN_PUSH_GAP_MS - now()
    if (wait > 0) await new Promise<void>((resolve) => setTimer(resolve, wait))
    const { version } = await deps.client.putSnapshot(profileId, token, snapshot)
    lastPushAt = now()
    update({ version, lastPushUtc: new Date(lastPushAt).toISOString() })
  }

  async function cycle(force: boolean): Promise<void> {
    const prefs = deps.getPrefs()
    if (!prefs.enabled || !prefs.profileId) {
      update({ phase: 'off', error: null })
      return schedule(CHECK_INTERVAL_MS)
    }
    if (!force && !deps.isGameActive()) {
      update({ phase: 'waiting-for-game', error: null })
      return schedule(CHECK_INTERVAL_MS)
    }

    try {
      const token = await deps.getToken()
      if (!token) throw new Error('Scalpel Stream is not set up on this PC. Disable and enable it again.')
      update({ phase: 'working' })

      const keyed = (await deps.keyedSource?.()) ?? null
      const who = keyed ? await resolveKeyed(prefs, keyed) : await resolveCharacter(prefs)
      const key = `${who.account}|${who.name}`
      const links = JSON.stringify(snapshotLinks(prefs))
      // The profile says when the source last saw the character change, so an unchanged
      // one costs no character download.
      const unchanged =
        lastPushed?.key === key &&
        lastPushed.updatedUtc === who.updatedUtc &&
        lastPushed.hideName === prefs.hideCharacterName &&
        lastPushed.links === links

      if (!unchanged || force) {
        let raw: NinjaCharacter | null = null
        try {
          raw = await (keyed ?? deps.source).fetchCharacter(who)
        } catch (e) {
          // The profile lists the character but poe.ninja won't hand over its gear:
          // publish what the streamer captured. Outages still fail and back off, and so
          // does a keyed source, whose list is simply out of date.
          if (keyed || !(e instanceof SourceError && e.kind === 'not-found')) throw e
        }
        if (raw) {
          const { snapshot, warnings } = deps.build(raw, prefs.hideCharacterName, keyed?.kind)
          local = null
          prunePatches(snapshot)
          base = snapshot
          await push(withPatches(snapshot), prefs.profileId, token)
          update({ warnings, capturedGear: null })
        } else {
          const gear = await deps.localGear.load(key)
          local = { key, who }
          patches = []
          base = deps.buildLocal(who, gear, prefs.hideCharacterName)
          await push(base, prefs.profileId, token)
          update({ warnings: [], capturedGear: gearCount(gear) })
        }
        lastPushed = { key, updatedUtc: who.updatedUtc, hideName: prefs.hideCharacterName, links }
      } else if (base && patches.some((p) => now() - p.at >= PATCH_TTL_MS)) {
        // Nothing new from the source, but a hotkey patch outlived its TTL: republish without it.
        patches = patches.filter((p) => now() - p.at < PATCH_TTL_MS)
        await push(withPatches(base), prefs.profileId, token)
      } else if (local && base?.patches.some((p) => now() - Date.parse(p.atUtc) >= PATCH_TTL_MS)) {
        // A capture stopped being "just updated": republish without its marker.
        base = deps.buildLocal(local.who, await deps.localGear.load(local.key), prefs.hideCharacterName)
        await push(base, prefs.profileId, token)
      }

      failures = 0
      update({
        phase: 'idle',
        error: null,
        character: { name: who.name, league: who.league, level: who.level },
        sourceUpdatedUtc: base?.source.updatedUtc ?? null,
      })
      schedule(keyed ? keyed.refreshMs() : CHECK_INTERVAL_MS)
    } catch (e) {
      failures++
      const retryAfter =
        (e instanceof StreamApiError || e instanceof SourceError) && e.retryAfterSec ? e.retryAfterSec * 1000 : 0
      const backoff = Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** (failures - 1))
      update({ phase: 'error', error: (e as Error).message })
      schedule(Math.max(retryAfter, backoff))
    }
  }

  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task)
    tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  function kick(force: boolean): Promise<void> {
    if (waiting) {
      waiting.force ||= force
      return waiting.done
    }
    const entry = { force, done: Promise.resolve() }
    waiting = entry
    entry.done = serial(() => {
      waiting = null
      return cycle(entry.force)
    })
    return entry.done
  }

  function capture(target: CaptureTarget, captured: Omit<CapturedItem, 'atUtc'>): Promise<void> {
    return serial(async () => {
      const prefs = deps.getPrefs()
      if (!prefs.enabled || !prefs.profileId || !base) {
        throw new Error('Scalpel Stream has not published your character yet.')
      }
      const token = await deps.getToken()
      if (!token) throw new Error('Scalpel Stream is not set up on this PC.')
      if (local) {
        const gear = applyCapture(await deps.localGear.load(local.key), target, {
          ...captured,
          atUtc: new Date(now()).toISOString(),
        })
        await deps.localGear.save(local.key, gear)
        base = deps.buildLocal(local.who, gear, prefs.hideCharacterName)
        await push(base, prefs.profileId, token)
        update({ capturedGear: gearCount(gear) })
        return
      }
      // poe.ninja's own flasks and charms stand; only paperdoll slots are patched over it.
      if (target.kind !== 'slot') return
      const { slot } = target
      patches = [
        ...patches.filter((p) => p.slot !== slot),
        { slot, item: captured.item, at: now(), replaced: itemKey(base.equipment[slot]) },
      ]
      await push(withPatches(base), prefs.profileId, token)
      update({})
    })
  }

  return {
    start() {
      stopped = false
      void kick(false)
    },
    stop() {
      stopped = true
      if (timer !== null) clearTimer(timer)
      timer = null
    },
    refresh() {
      if (!stopped) void kick(false)
    },
    pushNow() {
      return kick(true)
    },
    applyPatch(slot, item) {
      return capture({ kind: 'slot', slot }, { item, itemClass: '' })
    },
    capture,
    clearCaptured() {
      return serial(async () => {
        const prefs = deps.getPrefs()
        const token = await deps.getToken()
        if (!local || !prefs.enabled || !prefs.profileId || !token) return
        await deps.localGear.clear(local.key)
        base = deps.buildLocal(local.who, await deps.localGear.load(local.key), prefs.hideCharacterName)
        await push(base, prefs.profileId, token)
        update({ capturedGear: 0 })
      })
    },
    getStatus: () => status,
    currentSnapshot: () => base,
  }
}
