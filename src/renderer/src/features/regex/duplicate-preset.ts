import type { RegexPreset } from '@shared/types'

/** A copy of `preset` under a fresh id, named "<name> copy" ("<name> copy 2", ...
 *  if that name is taken). Copy the settings and colour, leaving the new preset
 *  unbound and outside the user's favourites. */
export function duplicatePreset(preset: RegexPreset, existing: RegexPreset[]): RegexPreset {
  const base = `${preset.name?.trim() || `Preset ${preset.id.slice(0, 6)}`} copy`
  const names = new Set(existing.map((p) => p.name))
  let name = base
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`
  const copy = structuredClone(preset)
  delete copy.favorite
  return { ...copy, id: crypto.randomUUID(), name }
}
