// @vitest-environment jsdom
import { fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PluginsSection } from './PluginsSection'
import { PoeVersionProvider } from '@renderer/shared/poe-version-context'
import type { RuntimeSettings } from '@shared/types'

function installApi(hotkeys: Array<{ action: string; pluginId: string; label: string }>): void {
  ;(window as unknown as { api: Record<string, unknown> }).api = {
    listInstalledPlugins: vi.fn(async () => [
      { manifest: { id: 'demo', name: 'Demo', version: '1.0.0', author: 'me' }, entryUrl: '' },
    ]),
    pluginListRegisteredHotkeys: vi.fn(async () => hotkeys),
    pluginFetchRegistry: vi.fn(async () => ({ ok: false, error: 'offline' })),
    pluginUninstall: vi.fn(async () => ({ ok: true })),
    onPluginInstalled: vi.fn(() => () => {}),
    onPluginUpdated: vi.fn(() => () => {}),
    onPluginHotkeysChanged: vi.fn(() => () => {}),
  }
}

const settings = { appMacros: [] } as unknown as RuntimeSettings
const noop = (): void => {}
const tryHotkey = (): boolean => true

describe('PluginsSection hotkey rows', () => {
  beforeEach(() => installApi([]))

  it('shows a bind row labeled by the hotkey for a plugin with one registered hotkey', async () => {
    installApi([{ action: 'plugin-overlay:demo', pluginId: 'demo', label: 'Toggle Event Log' }])
    const { findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    expect(await findByText('Toggle Event Log')).toBeTruthy()
  })

  it('shows two bind rows for a plugin with both an action and an overlay hotkey', async () => {
    installApi([
      { action: 'plugin:demo', pluginId: 'demo', label: 'Quick check' },
      { action: 'plugin-overlay:demo', pluginId: 'demo', label: 'Toggle Event Log' },
    ])
    const { findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    expect(await findByText('Quick check')).toBeTruthy()
    expect(await findByText('Toggle Event Log')).toBeTruthy()
  })

  it('shows no hotkey label when the plugin registered none', async () => {
    installApi([])
    const { queryByText, findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Demo')
    expect(queryByText('Toggle Event Log')).toBeNull()
  })
})

describe('PluginsSection installed icon', () => {
  it('falls back to the registry iconUrl when the installed manifest omits one', async () => {
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      listInstalledPlugins: vi.fn(async () => [
        { manifest: { id: 'demo', name: 'Demo', version: '1.0.0', author: 'me' }, entryUrl: '' },
      ]),
      pluginListRegisteredHotkeys: vi.fn(async () => []),
      pluginFetchRegistry: vi.fn(async () => ({
        ok: true,
        snapshot: { plugins: [{ id: 'demo', latestVersion: '1.0.0', iconUrl: 'http://example/demo-icon.png' }] },
      })),
      pluginUninstall: vi.fn(async () => ({ ok: true })),
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUpdated: vi.fn(() => () => {}),
      onPluginHotkeysChanged: vi.fn(() => () => {}),
    }
    const { container, findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Demo')
    await waitFor(() => {
      expect(container.querySelector('img[src="http://example/demo-icon.png"]')).toBeTruthy()
    })
  })
})

describe('PluginsSection icon fallback', () => {
  function installApiWithIcon(iconUrl?: string): void {
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      listInstalledPlugins: vi.fn(async () => [
        { manifest: { id: 'demo', name: 'Demo', version: '1.0.0', author: 'me', iconUrl }, entryUrl: '' },
      ]),
      pluginListRegisteredHotkeys: vi.fn(async () => []),
      pluginFetchRegistry: vi.fn(async () => ({ ok: false, error: 'offline' })),
      pluginUninstall: vi.fn(async () => ({ ok: true })),
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUpdated: vi.fn(() => () => {}),
      onPluginHotkeysChanged: vi.fn(() => () => {}),
    }
  }

  it('renders an img with the iconUrl when one is supplied', async () => {
    installApiWithIcon('http://example/demo-icon.png')
    const { container, findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Demo')
    expect(container.querySelector('img[src="http://example/demo-icon.png"]')).toBeTruthy()
  })

  it('falls back to the initial when the img fails to load', async () => {
    installApiWithIcon('http://example/demo-icon.png')
    const { container, findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Demo')
    const img = container.querySelector('img[src="http://example/demo-icon.png"]') as HTMLImageElement
    expect(img).toBeTruthy()
    fireEvent.error(img)
    expect(container.querySelector('img')).toBeNull()
    expect(await findByText('D')).toBeTruthy()
  })

  it('renders the initial with no img when no iconUrl is supplied', async () => {
    installApiWithIcon(undefined)
    const { container, findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Demo')
    expect(container.querySelector('img')).toBeNull()
    expect(await findByText('D')).toBeTruthy()
  })
})

it('renders the auto-update toggle and flips pluginAutoUpdate', async () => {
  installApi([])
  const update = vi.fn()
  const settings = { appMacros: [], pluginAutoUpdate: false } as unknown as RuntimeSettings
  const { findByText } = render(
    <PluginsSection onError={() => {}} settings={settings} update={update} tryHotkey={() => true} />,
  )
  // The clickable element is the toggle row (role=switch); the label sits above
  // it. Scope to the toggle's own section so installed-row action buttons are
  // not matched.
  const label = await findByText('Auto-update plugins')
  const row = label.closest('[role="switch"]') as HTMLElement
  fireEvent.click(row)
  expect(update).toHaveBeenCalledWith('pluginAutoUpdate', true)
})

describe('PluginsSection installed repo link', () => {
  it('renders a Repo link from the manifest homepage and opens it externally on click', async () => {
    const openExternal = vi.fn()
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      listInstalledPlugins: vi.fn(async () => [
        {
          manifest: {
            id: 'demo',
            name: 'Demo',
            version: '1.0.0',
            author: 'me',
            homepage: 'https://github.com/me/demo',
          },
          entryUrl: '',
        },
      ]),
      pluginListRegisteredHotkeys: vi.fn(async () => []),
      pluginFetchRegistry: vi.fn(async () => ({ ok: false, error: 'offline' })),
      pluginUninstall: vi.fn(async () => ({ ok: true })),
      openExternal,
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUpdated: vi.fn(() => () => {}),
      onPluginHotkeysChanged: vi.fn(() => () => {}),
    }
    const { findByRole } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    const link = (await findByRole('link', { name: 'Repo' })) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://github.com/me/demo')
    fireEvent.click(link)
    expect(openExternal).toHaveBeenCalledWith('https://github.com/me/demo')
  })

  it('falls back to the registry homepage when the installed manifest omits one', async () => {
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      listInstalledPlugins: vi.fn(async () => [
        { manifest: { id: 'demo', name: 'Demo', version: '1.0.0', author: 'me' }, entryUrl: '' },
      ]),
      pluginListRegisteredHotkeys: vi.fn(async () => []),
      pluginFetchRegistry: vi.fn(async () => ({
        ok: true,
        snapshot: {
          plugins: [{ id: 'demo', latestVersion: '1.0.0', homepage: 'https://github.com/me/demo-registry' }],
        },
      })),
      pluginUninstall: vi.fn(async () => ({ ok: true })),
      openExternal: vi.fn(),
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUpdated: vi.fn(() => () => {}),
      onPluginHotkeysChanged: vi.fn(() => () => {}),
    }
    const { findByRole } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    const link = (await findByRole('link', { name: 'Repo' })) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://github.com/me/demo-registry')
  })

  it('renders no Repo link when neither manifest nor registry provides a homepage', async () => {
    installApi([])
    const { findByText, queryByRole } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Demo')
    expect(queryByRole('link', { name: 'Repo' })).toBeNull()
  })
})

describe('PluginsSection update button', () => {
  it('shows an Update button when the registry has a newer version and calls update', async () => {
    const pluginUpdateFromRegistry = vi.fn(async () => ({ ok: true as const, id: 'demo' }))
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      listInstalledPlugins: vi.fn(async () => [
        {
          manifest: {
            manifestVersion: 1,
            id: 'demo',
            name: 'Demo',
            version: '1.0.0',
            author: 'me',
            description: 'd',
            scalpelMinVersion: '>=0.0.0',
          },
          entryUrl: '',
        },
      ]),
      pluginListRegisteredHotkeys: vi.fn(async () => []),
      pluginFetchRegistry: vi.fn(async () => ({
        ok: true,
        snapshot: {
          schemaVersion: 1,
          plugins: [
            {
              id: 'demo',
              name: 'Demo',
              author: 'me',
              description: 'd',
              repo: 'me/demo',
              latestVersion: '2.0.0',
              scalpelMinVersion: '>=0.0.0',
              sha256: '0'.repeat(64),
            },
          ],
        },
      })),
      pluginUninstall: vi.fn(async () => ({ ok: true })),
      pluginUpdateFromRegistry,
      onPluginInstalled: vi.fn(() => () => {}),
      onPluginUpdated: vi.fn(() => () => {}),
      onPluginHotkeysChanged: vi.fn(() => () => {}),
    }
    const { findByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    const btn = await findByText('Update to v2.0.0')
    fireEvent.click(btn)
    await waitFor(() => expect(pluginUpdateFromRegistry).toHaveBeenCalled())
  })
})

describe('PluginsSection browse search', () => {
  it('starts on the active game, follows a switch, and clears when the chip is clicked again', async () => {
    installApi([])
    const entry = { author: 'me', description: 'd', latestVersion: '1.0.0', scalpelMinVersion: '>=0.0.0' }
    window.api.pluginFetchRegistry = vi.fn(async () => ({
      ok: true,
      snapshot: {
        schemaVersion: 1,
        plugins: [
          { ...entry, id: 'one', name: 'First', poeVersions: [1] },
          { ...entry, id: 'two', name: 'Second', poeVersions: [2] },
          { ...entry, id: 'both', name: 'Shared' },
        ],
      },
    })) as unknown as typeof window.api.pluginFetchRegistry
    const ui = (version: 1 | 2): JSX.Element => (
      <PoeVersionProvider version={version}>
        <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />
      </PoeVersionProvider>
    )
    const { findByText, getByRole, getByPlaceholderText, queryByText, rerender } = render(ui(2))
    await findByText('Second')
    expect(queryByText('First')).toBeNull()
    expect(queryByText('Shared')).toBeTruthy()

    rerender(ui(1))
    expect(queryByText('First')).toBeTruthy()
    expect(queryByText('Second')).toBeNull()

    // A game in the search replaces the chip, and the chips show it.
    const input = getByPlaceholderText('Search plugins...')
    fireEvent.change(input, { target: { value: 'poe 2' } })
    expect(queryByText('Second')).toBeTruthy()
    expect(getByRole('button', { name: 'PoE 2' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(input, { target: { value: '' } })

    fireEvent.click(getByRole('button', { name: 'PoE 2' }))
    expect(queryByText('First')).toBeNull()
    expect(queryByText('Second')).toBeTruthy()

    fireEvent.click(getByRole('button', { name: 'PoE 2' }))
    expect(queryByText('First')).toBeTruthy()
    expect(queryByText('Second')).toBeTruthy()
  })

  it('filters the browse list by name and description and reports when nothing matches', async () => {
    installApi([])
    const entry = { author: 'me', latestVersion: '1.0.0', scalpelMinVersion: '>=0.0.0' }
    window.api.pluginFetchRegistry = vi.fn(async () => ({
      ok: true,
      snapshot: {
        schemaVersion: 1,
        plugins: [
          { ...entry, id: 'calc', name: 'Calculator', description: 'Do math with.' },
          { ...entry, id: 'now-playing', name: 'Now Playing', description: 'Controls Spotify.' },
        ],
      },
    })) as unknown as typeof window.api.pluginFetchRegistry
    const { findByText, getByPlaceholderText, queryByText } = render(
      <PluginsSection onError={noop} settings={settings} update={noop} tryHotkey={tryHotkey} />,
    )
    await findByText('Calculator')
    const input = getByPlaceholderText('Search plugins...')

    fireEvent.change(input, { target: { value: 'spotfy' } })
    expect(queryByText('Now Playing')).toBeTruthy()
    expect(queryByText('Calculator')).toBeNull()

    fireEvent.change(input, { target: { value: 'zzz' } })
    expect(queryByText('No matching plugins.')).toBeTruthy()

    fireEvent.change(input, { target: { value: '' } })
    expect(queryByText('Calculator')).toBeTruthy()
    // Searching only narrows Browse; the installed list stays put.
    expect(queryByText('Demo')).toBeTruthy()
  })
})
