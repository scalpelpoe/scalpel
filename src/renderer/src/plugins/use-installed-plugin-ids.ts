import { useEffect, useState } from 'react'

/** Track installed plugin ids across install/uninstall events.
 *  Returns undefined until the initial list resolves so callers keep
 *  conservative collision checks before the IPC completes. */
export function useInstalledPluginIds(): ReadonlySet<string> | undefined {
  const [installedIds, setInstalledIds] = useState<ReadonlySet<string> | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    let seq = 0
    const refresh = (): void => {
      const promise = window.api?.listInstalledPlugins?.()
      if (!promise) return
      const id = ++seq
      void promise
        .then((list) => {
          if (!cancelled && id === seq) setInstalledIds(new Set(list.map((p) => p.manifest.id)))
        })
        .catch(() => {})
    }
    refresh()
    const offInstalled = window.api?.onPluginInstalled?.(refresh)
    const offUninstalled = window.api?.onPluginUninstalled?.(refresh)
    return () => {
      cancelled = true
      offInstalled?.()
      offUninstalled?.()
    }
  }, [])

  return installedIds
}
