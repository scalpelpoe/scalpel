import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { UpdateOverlayState } from '@shared/contracts/updates'
import { record, versionPattern } from './release'

const marker = 'just-updated.json'
const file = (name: string) => join(app.getPath('userData'), name)
const MAX_BYTES = 2 * 1024 * 1024

function read(name: string, consume = false): unknown {
  try {
    if (statSync(file(name)).size <= MAX_BYTES) return JSON.parse(readFileSync(file(name), 'utf8'))
  } catch {
    // Older clients may have left a partial update marker.
  } finally {
    if (consume) discard(name)
  }
}

export function discard(name = marker): void {
  try {
    rmSync(file(name), { force: true })
  } catch (error) {
    console.warn('[Updater] Could not clear update marker:', error)
  }
}

function overlay(value: unknown): UpdateOverlayState | undefined {
  if (!record(value) || typeof value.view !== 'string' || value.view.length > 256) return
  const { overlayData, priceCheckData } = value
  const hasItem = (data: unknown): data is Record<string, unknown> =>
    record(data) && record(data.item) && typeof data.item.baseType === 'string'
  return {
    view: value.view,
    overlayData: hasItem(overlayData) && Array.isArray(overlayData.matches) ? overlayData : null,
    priceCheckData: hasItem(priceCheckData) && Array.isArray(priceCheckData.statFilters) ? priceCheckData : null,
  }
}

// Keep the snapshot and its target together. A failed install must never
// restore this view during a later, unrelated update.
export function saveHandoff(version: string, state: unknown): void {
  const snapshot = JSON.stringify({ version, state: overlay(state) })
  writeFileSync(file(marker), Buffer.byteLength(snapshot) <= MAX_BYTES ? snapshot : JSON.stringify({ version }))
}

export function takeHandoff() {
  const updated = read(marker, true)
  const legacyState = read('overlay-state.json', true)
  if (!record(updated) || typeof updated.version !== 'string' || !versionPattern.test(updated.version)) return
  const version = updated.version
  const legacy = read('install-manifest.json')
  const bridge =
    process.platform === 'win32' &&
    record(legacy) &&
    legacy.bridge === true &&
    legacy.version === version &&
    legacy.electronVersion === process.versions.electron
  const continueTo =
    bridge && typeof legacy.continueTo === 'string' && versionPattern.test(legacy.continueTo)
      ? legacy.continueTo
      : undefined
  return { version, continueTo, state: overlay(updated.state ?? (bridge ? legacyState : undefined)) }
}
