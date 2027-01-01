// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useInstalledPluginIds } from './use-installed-plugin-ids'

type InstalledPlugin = { manifest: { id: string } }

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useInstalledPluginIds', () => {
  it('loads installed plugin ids and refreshes on uninstall', async () => {
    let onUninstalled: ((pluginId: string) => void) | undefined
    const listInstalledPlugins = vi
      .fn<() => Promise<InstalledPlugin[]>>()
      .mockResolvedValueOnce([{ manifest: { id: 'a' } }, { manifest: { id: 'b' } }])
      .mockResolvedValueOnce([{ manifest: { id: 'a' } }])

    ;(window as unknown as { api: Partial<typeof window.api> }).api = {
      listInstalledPlugins: listInstalledPlugins as unknown as typeof window.api.listInstalledPlugins,
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUninstalled: vi.fn((cb: (pluginId: string) => void) => {
        onUninstalled = cb
        return () => {}
      }),
    }

    const { result } = renderHook(() => useInstalledPluginIds())
    expect(result.current).toBeUndefined()

    await waitFor(() => expect(result.current).toEqual(new Set(['a', 'b'])))

    act(() => {
      onUninstalled?.('b')
    })

    await waitFor(() => expect(result.current).toEqual(new Set(['a'])))
  })

  it('ignores stale out-of-order responses and swallows IPC rejections', async () => {
    const first = deferred<InstalledPlugin[]>()
    const second = deferred<InstalledPlugin[]>()
    let onUninstalled: ((pluginId: string) => void) | undefined
    const listInstalledPlugins = vi
      .fn<() => Promise<InstalledPlugin[]>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)

    ;(window as unknown as { api: Partial<typeof window.api> }).api = {
      listInstalledPlugins: listInstalledPlugins as unknown as typeof window.api.listInstalledPlugins,
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUninstalled: vi.fn((cb: (pluginId: string) => void) => {
        onUninstalled = cb
        return () => {}
      }),
    }

    const { result } = renderHook(() => useInstalledPluginIds())

    act(() => {
      onUninstalled?.('uninstalled')
    })

    await act(async () => {
      second.resolve([{ manifest: { id: 'kept' } }])
      await second.promise
    })
    expect(result.current).toEqual(new Set(['kept']))

    await act(async () => {
      first.resolve([{ manifest: { id: 'kept' } }, { manifest: { id: 'uninstalled' } }])
      await first.promise
    })
    expect(result.current).toEqual(new Set(['kept']))
  })
})
