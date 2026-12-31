import type { Keystone } from '@scalpel/stream-contract'
import { useState } from 'react'
import { hostedUrl, iconKey, useTreeIndex } from '../tree/use-tree-index'

/** `icon` only says which art it is; the picture comes from the hosted tree files. */
export function KeystoneArt({ icon, size = 'w-10 h-10' }: { icon: string | null; size?: string }): JSX.Element {
  const [failed, setFailed] = useState(false)
  const keystones = useTreeIndex()?.images?.keystones
  const src = icon ? hostedUrl(keystones?.[iconKey(icon)]) : null
  if (!src || failed) return <div className={`${size} shrink-0`} />
  return <img className={`${size} shrink-0 object-contain`} src={src} alt="" onError={() => setFailed(true)} />
}

/** Keystone art, with the name and what it does beside it. */
export function KeystoneList({ keystones }: { keystones: Keystone[] }): JSX.Element {
  if (keystones.length === 0) return <div className="ssv-message">No keystones allocated.</div>
  return (
    <div className="flex flex-col gap-1.5">
      {keystones.map((k) => (
        <div key={k.name} className="flex items-start gap-2.5 p-2 rounded bg-black/30">
          <KeystoneArt icon={k.icon} />
          <div className="min-w-0">
            <div className="font-bold text-accent">{k.name}</div>
            {k.stats.map((line, i) => (
              <div key={i} className="text-[11px] text-text-dim whitespace-pre-line">
                {line}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
