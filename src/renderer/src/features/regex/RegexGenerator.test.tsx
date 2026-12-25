// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegexPreset, RuntimeSettings } from '@shared/types'
import { RegexGenerator } from './RegexGenerator'
import { PoeVersionProvider } from '../../shared/poe-version-context'

const original: RegexPreset = {
  id: 'orig',
  name: 'Vendor rares',
  color: '#66bb6a',
  generator: 'custom',
  avoid: [],
  want: [],
  wantMode: 'any',
  qualifiers: {},
  nightmare: false,
  customRegex: 'rare',
  regex: 'rare',
}

let stored: RegexPreset[] = []

function installApi(): void {
  ;(window as unknown as { api: Partial<typeof window.api> }).api = {
    getRegexPresets: vi.fn(async () => stored),
    onRegexPresetsChanged: vi.fn(() => () => {}),
    reportRegex: vi.fn(),
    onRateLimit: vi.fn(() => () => {}),
    saveRegexPreset: vi.fn(async (preset: RegexPreset) => {
      const i = stored.findIndex((p) => p.id === preset.id)
      stored = i >= 0 ? stored.map((p) => (p.id === preset.id ? preset : p)) : [...stored, preset]
      return stored
    }),
    deleteRegexPreset: vi.fn(async (id: string) => {
      stored = stored.filter((p) => p.id !== id)
      return stored
    }),
    openExternal: vi.fn(),
  }
}

describe('RegexGenerator saved presets', () => {
  beforeEach(() => {
    stored = [structuredClone(original)]
    const storage = new Map<string, string>([
      ['scalpel:regex:poe1:generator', 'custom'],
      ['scalpel:regex:poe1:custom', 'rare'],
    ])
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        get length() {
          return storage.size
        },
        key: (i: number) => [...storage.keys()][i] ?? null,
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    })
    installApi()
  })

  const custom = (initialSaveOpen?: boolean): JSX.Element => (
    <RegexGenerator
      initialSaveOpen={initialSaveOpen}
      settings={{ appMacros: [] } as unknown as RuntimeSettings}
      update={vi.fn()}
      tryHotkey={() => true}
    />
  )
  const openCustom = (initialSaveOpen = true) => render(custom(initialSaveOpen))

  it('takes the Save & Bind default once it is known and does not save it as a choice', async () => {
    stored = []
    const save = () => screen.getByRole('button', { name: 'Save & Bind' })
    const first = render(custom())
    await act(async () => first.rerender(custom(false)))
    expect(save()).toHaveAttribute('aria-pressed', 'false')
    // Resizing the panel afterwards does not move it under the player.
    await act(async () => first.rerender(custom(true)))
    expect(save()).toHaveAttribute('aria-pressed', 'false')
    first.unmount()
    await act(async () => {
      openCustom(true)
    })
    expect(save()).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens the filters first on short panels and remembers an explicit choice', async () => {
    stored = []
    const first = openCustom(false)
    const save = () => screen.getByRole('button', { name: 'Save & Bind' })
    expect(save()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(save())
    expect(screen.getByRole('textbox', { name: 'Saved Regex Name' })).toBeVisible()
    first.unmount()
    await act(async () => {
      openCustom(false)
    })
    expect(save()).toHaveAttribute('aria-pressed', 'true')
  })

  it('only confirms a successful copy, resets feedback on edits and labels overlong strings', async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error('Denied')).mockResolvedValue(undefined)
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      openCustom()
      const copy = screen.getByRole('button', { name: 'Copy' })
      fireEvent.click(copy)
      expect(await screen.findByRole('alert')).toHaveTextContent('Copy failed')
      expect(copy).toHaveTextContent(/^Copy$/)
      expect(writeText).toHaveBeenCalledWith('rare')
      fireEvent.click(copy)
      await screen.findByRole('button', { name: 'Copied!' })
      expect(screen.queryByRole('alert')).toBeNull()
      fireEvent.change(screen.getByPlaceholderText('Paste your custom regex here'), {
        target: { value: 'x'.repeat(300) },
      })
      expect(copy).toHaveTextContent(/^Copy$/)
      expect(screen.getByText('Over limit')).toBeVisible()
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('does not resume editing a preset when its name finishes saving after Start New', async () => {
    stored = []
    openCustom()
    const input = screen.getByRole('textbox', { name: 'Saved Regex Name' })
    fireEvent.change(input, { target: { value: 'Last preset' } })
    await act(async () => {
      fireEvent.blur(input)
      fireEvent.click(screen.getByRole('button', { name: 'Start New' }))
    })
    expect(stored[0].name).toBe('Last preset')
    expect(screen.queryByText('Editing')).toBeNull()
    expect(screen.getByText('Add a name, color or hotkey to save')).toBeVisible()
  })

  it('keeps separate Waystone presets when the displayed tags collide or the tab changes', async () => {
    stored = []
    render(
      <PoeVersionProvider version={2}>
        <RegexGenerator
          settings={{ appMacros: [] } as unknown as RuntimeSettings}
          update={vi.fn()}
          tryHotkey={() => true}
        />
      </PoeVersionProvider>,
    )
    const startNew = () => fireEvent.click(screen.getByRole('button', { name: 'Start New' }))
    const save = async (name: string) => {
      const input = screen.getByRole('textbox', { name: 'Saved Regex Name' })
      fireEvent.change(input, { target: { value: name } })
      await act(async () => {
        fireEvent.blur(input)
      })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Avoid' }))
    fireEvent.click(screen.getByText(/as Extra Fire/))
    await save('No fire')
    const first = structuredClone(stored[0])
    startNew()
    fireEvent.click(screen.getByText(/as Extra Chaos/))
    await save('No chaos')
    startNew()
    fireEvent.click(screen.getByRole('button', { name: 'Want' }))
    fireEvent.click(screen.getByText(/as Extra Chaos/))
    await save('Want chaos')
    expect(stored).toHaveLength(3)
    expect(stored[0]).toEqual(first)
    expect(stored[1].avoid).toEqual(stored[2].want)
    expect(stored[1].regex).not.toEqual(stored[2].regex)
  })

  it('stars and unstars a saved preset without a binding and keeps its star through edits', async () => {
    const update = vi.fn()
    render(
      <RegexGenerator
        settings={{ appMacros: [] } as unknown as RuntimeSettings}
        update={update}
        tryHotkey={() => true}
      />,
    )
    const star = await screen.findByRole('button', { name: 'Add to favourites' })
    fireEvent.click(star)
    await screen.findByRole('button', { name: 'Remove from favourites' })
    expect(stored).toEqual([{ ...original, favorite: true }])
    fireEvent.click(screen.getByText('Vendor rares'))
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    fireEvent.change(screen.getByPlaceholderText('Paste your custom regex here'), { target: { value: 'rare|magic' } })
    await waitFor(() => expect(stored[0].regex).toBe('rare|magic'))
    expect(screen.getByText('Editing')).toHaveTextContent('Editing Vendor rares')
    expect(screen.queryByText('Add a name, color or hotkey to save')).toBeNull()
    // Emptying the regex does not autosave, so the line goes away.
    const output = screen.getByPlaceholderText('Paste your custom regex here')
    fireEvent.change(output, { target: { value: '' } })
    expect(screen.queryByText('Editing')).toBeNull()
    fireEvent.change(output, { target: { value: 'rare|magic' } })
    expect(stored[0].favorite).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from favourites' }))
    await screen.findByRole('button', { name: 'Add to favourites' })
    expect(stored[0]).toMatchObject({ id: original.id, favorite: false, regex: 'rare|magic' })
    expect(update).not.toHaveBeenCalled()
  })

  it('saves a copy, then writes later edits to the copy and leaves the original alone', async () => {
    render(
      <RegexGenerator
        settings={{ appMacros: [] } as unknown as RuntimeSettings}
        update={vi.fn()}
        tryHotkey={() => true}
      />,
    )

    // Load opens on its own when the tab already has saved presets.
    const chip = (await screen.findByText('Vendor rares')).closest('[role="button"]') as HTMLElement
    fireEvent.click(within(chip).getByRole('button', { name: 'Duplicate preset' }))

    expect(await screen.findByText('Editing')).toHaveTextContent('Editing Vendor rares copy')
    const copy = stored.find((p) => p.name === 'Vendor rares copy')
    expect(copy).toBeDefined()
    expect(copy?.id).not.toBe('orig')
    expect(copy).toMatchObject({ color: '#66bb6a', customRegex: 'rare', generator: 'custom' })

    // Loading the copy fills the form on the next animation frame. Let that land first,
    // or a late frame overwrites the edit below.
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

    // Drive the 400ms auto-save debounce with fake timers so a slow CI runner
    // can't outlast a wall-clock waitFor.
    vi.useFakeTimers()
    try {
      fireEvent.change(screen.getByPlaceholderText('Paste your custom regex here'), {
        target: { value: 'rare|magic' },
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400)
      })
    } finally {
      vi.useRealTimers()
    }

    await waitFor(() => expect(stored.find((p) => p.id === copy?.id)?.regex).toBe('rare|magic'))
    expect(stored.find((p) => p.id === copy?.id)?.customRegex).toBe('rare|magic')
    expect(stored.find((p) => p.id === 'orig')).toEqual(original)
    expect(vi.mocked(window.api.saveRegexPreset).mock.calls.every(([p]) => p.id !== 'orig')).toBe(true)
  })
})
