import type { StreamSnapshot } from '@scalpel/stream-contract'
import { IconGlow } from '@renderer/shared/IconGlow'
import { useEffect, useState } from 'react'
import { STALE_AFTER_MS } from '../config'
import { ageMs, ageShort, ageText } from '../data/time'
import { hostedUrl, useTreeIndex } from '../tree/use-tree-index'

/** poe.ninja data this much older than the publish time is worth calling out separately. */
const SOURCE_LAG_NOTE_MS = 30 * 60 * 1000

/** Nav timing: when Scalpel published, plus when poe.ninja last synced the gear if that lags behind. */
export function UpdatedAge({ snapshot, now }: { snapshot: StreamSnapshot; now: number }): JSX.Element {
  const stale = ageMs(snapshot.publishedUtc, now) > STALE_AFTER_MS
  const lagging = Date.parse(snapshot.publishedUtc) - Date.parse(snapshot.source.updatedUtc) > SOURCE_LAG_NOTE_MS
  const title = [
    `Published ${ageText(snapshot.publishedUtc, now)}.`,
    lagging ? `poe.ninja last synced this gear ${ageText(snapshot.source.updatedUtc, now)}.` : null,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <span className="shrink-0 whitespace-nowrap text-[10px] text-text-dim" title={title}>
      <span className={stale ? 'ssv-stale' : undefined}>Updated {ageShort(snapshot.publishedUtc, now)}</span>
      {lagging && <span> · synced {ageShort(snapshot.source.updatedUtc, now)}</span>}
    </span>
  )
}

/** False once the image fails to load. */
function useImageLoads(src: string | null | undefined): boolean {
  const [ok, setOk] = useState(true)
  useEffect(() => {
    setOk(true)
    if (!src) return
    const probe = new Image()
    probe.onerror = () => setOk(false)
    probe.src = src
    return () => {
      probe.onerror = null
    }
  }, [src])
  return ok
}

const PORTRAIT = 40

/** Square portrait in Scalpel's icon glow; falls back to the class initial. `src` is undefined
 *  until the hosted index says whether there is one. */
function Portrait({ characterClass, src }: { characterClass: string; src: string | null | undefined }): JSX.Element {
  const loads = useImageLoads(src)
  if (src === undefined) return <div className="w-10 h-10 shrink-0" />
  if (!src || !loads) {
    return (
      <div
        className="w-10 h-10 shrink-0 rounded-[4px] border border-border flex items-center justify-center bg-black/30 text-accent font-bold"
        aria-hidden
      >
        {characterClass.charAt(0)}
      </div>
    )
  }
  return (
    <IconGlow
      src={src}
      size={PORTRAIT}
      blur={14}
      opacity={0.6}
      objectFit="cover"
      alt={characterClass}
      imgStyle={{ borderRadius: 4 }}
    />
  )
}

/** The hero under the nav, as on Scalpel's filter tab (ItemSummary): ascendancy portrait,
 *  character name, and "Level N Ascendancy" on the darker card background. */
export function CharacterHeader({ snapshot }: { snapshot: StreamSnapshot }): JSX.Element {
  const { character, passives } = snapshot
  const index = useTreeIndex()
  // An ascendancy newer than the streamer's Scalpel arrives as its base class, so the hosted
  // tree files get the last word on GGG's own id.
  const className = (passives && index?.classes[passives.classId]) || character.class
  const portrait = index === undefined ? undefined : hostedUrl(index?.images?.classes[className])
  return (
    <div className="ssv-hero bg-bg-card border-b border-border flex gap-[10px] items-center overflow-hidden px-3 py-[10px] shrink-0">
      <Portrait characterClass={className} src={portrait} />
      {/* The name's line box has more room above its capitals than the level line has below
          its baseline, so bottom padding centres the glyphs, not the line boxes, on the
          portrait. Line heights stay as they are: `truncate` clips descenders on tighter ones. */}
      <div className="flex-1 flex flex-col min-w-0 pb-[3px] relative z-[1]">
        <span className="font-bold text-sm text-text truncate">{character.name ?? 'Hidden character'}</span>
        <span className="text-text-dim text-xs truncate">
          Level {character.level} {className}
        </span>
      </div>
    </div>
  )
}
