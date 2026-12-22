import { Search } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { useEffect, useState } from 'react'
import type { SearchIconRequest } from '../../site/search-icons-client'
import { useEnv } from '../env'

/** Art for the item a saved search is about, or a search glyph when we can't tell. */
export function SearchIcon({ search, size = 22 }: { search: SearchIconRequest; size?: number }): JSX.Element {
  const env = useEnv()
  const { game, title, slug, query } = search
  // Undefined while we wait: an empty box, so the glyph doesn't flash before the art.
  const [url, setUrl] = useState<string | null | undefined>(() => {
    const now = env.searchIcon({ game, title, slug, query })
    return now instanceof Promise ? undefined : now
  })
  // A slug's query never changes, so it isn't a dependency.
  useEffect(() => {
    let live = true
    void Promise.resolve(env.searchIcon({ game, title, slug, query })).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [env, game, title, slug])

  return (
    <span
      aria-hidden
      className="inline-flex items-center justify-center shrink-0 text-text-dim"
      style={{ width: size, height: size }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          // The art is dark and tiny here; lift it off the panel.
          className="max-w-full max-h-full object-contain brightness-[1.35]"
          onError={() => setUrl(null)}
        />
      ) : (
        url === null && <Search {...IP} size={Math.round(size * 0.6)} />
      )}
    </span>
  )
}
