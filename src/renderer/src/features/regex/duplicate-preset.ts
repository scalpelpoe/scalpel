import type { RegexPreset } from '@shared/types'

/** A copy of `preset` under a fresh id, named "<name> copy" ("<name> copy 2", ...
 *  if that name is taken) so it never collides with a saved preset. Everything
 *  else carries over, colour included. Deep-cloned so the copy shares no arrays
 *  or objects with the original. Hotkeys aren't on the preset (macros point at a
 *  preset id), so the copy starts unbound. */
export function duplicatePreset(preset: RegexPreset, existing: RegexPreset[]): RegexPreset {
  const base = `${preset.name?.trim() || `Preset ${preset.id.slice(0, 6)}`} copy`
  const names = new Set(existing.map((p) => p.name))
  let name = base
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`
  return { ...structuredClone(preset), id: crypto.randomUUID(), name }
}
