// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppWindow } from './AppWindow'

const ensureProfileForGame = vi.fn(async () => {})
const setProfileSettingForGame = vi.fn(async () => {})
const setSetting = vi.fn(async () => {})
const finishOnboarding = vi.fn(async () => ({ ok: true }))

function installApi(settings: Record<string, unknown> = {}): void {
  const known: Record<string, unknown> = {
    getSettings: async () => ({
      poeVersion: 1,
      hotkey: 'CommandOrControl+D',
      priceCheckHotkey: 'CommandOrControl+A',
      onboardingCompleted: false,
      activeProfile: null,
      leaguesPoe1: ['Mirage', 'Standard'],
      leaguesPoe2: ['Runes', 'Standard'],
      ...settings,
    }),
    refreshLeagues: async () => {},
    poeCheckAuth: async () => ({ loggedIn: false }),
    getUpdateState: async () => ({}),
    pluginFetchRegistry: async () => ({ ok: false }),
    ensureProfileForGame,
    setProfileSettingForGame,
    setSetting,
    finishOnboarding,
  }
  const api = new Proxy(known, {
    get: (target, key: string) =>
      target[key] ??
      (key.startsWith('on') ? () => () => {} : async () => (/^(list|scan|get.*s$)/.test(key) ? [] : null)),
  })
  Object.assign(window, { api })
}

beforeEach(() => {
  vi.clearAllMocks()
  Element.prototype.scrollTo = vi.fn() as never
  // jsdom's own close() would take the document away from the rest of the file.
  window.close = vi.fn()
})
afterEach(cleanup)

describe('leaving onboarding early', () => {
  it('offers the defaults once a game is picked, and sets that game up', async () => {
    installApi()
    render(<AppWindow />)
    const poe2 = await screen.findByAltText('Path of Exile 2')
    expect(screen.queryByRole('button', { name: 'Use defaults and finish' })).toBeNull()

    fireEvent.click(poe2)
    fireEvent.click(screen.getByRole('button', { name: 'Use defaults and finish' }))

    await screen.findByText("You're all set!")
    expect(ensureProfileForGame).toHaveBeenCalledWith(2)
    expect(ensureProfileForGame).not.toHaveBeenCalledWith(1)
    expect(setSetting).toHaveBeenCalledWith('poeVersion', 2)
    expect(screen.getByText('Ctrl+D')).toBeInTheDocument()
    expect(screen.getByText('Ctrl+A')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close Window' }))
    await waitFor(() => expect(finishOnboarding).toHaveBeenCalledOnce())
  })

  it('saves the league picked for each game and stays on the running game', async () => {
    installApi({ poeVersion: 2 })
    render(<AppWindow />)
    fireEvent.click(await screen.findByAltText('Path of Exile 1'))
    fireEvent.click(screen.getByAltText('Path of Exile 2'))
    expect(screen.getByLabelText('PoE1 League')).toHaveValue('Mirage')
    fireEvent.change(screen.getByLabelText('PoE2 League'), { target: { value: 'Standard' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use defaults and finish' }))

    await screen.findByText("You're all set!")
    // PoE1 was left alone, so its profile keeps the league it was created with.
    expect(setProfileSettingForGame.mock.calls).toEqual([[2, 'league', 'Standard']])
    expect(ensureProfileForGame).toHaveBeenCalledWith(1)
    expect(setSetting).toHaveBeenCalledWith('poeVersion', 2)
  })

  it('stays on the welcome page when saving fails, and can try again', async () => {
    installApi()
    ensureProfileForGame.mockRejectedValueOnce(new Error('disk full'))
    render(<AppWindow />)
    fireEvent.click(await screen.findByAltText('Path of Exile 2'))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save setup. Try again.")
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText(/^Step 1 of/i)
  })

  it('passes over the filter list when the folder is skipped', async () => {
    installApi({ onboardingStep: 'filter-folder-poe2', onboardingSelectedGames: { poe1: false, poe2: true } })
    render(<AppWindow />)
    fireEvent.click(await screen.findByRole('button', { name: 'Skip for now' }))
    await screen.findByText('Set your filter hotkey')
  })

  it('creates the second game profile when skipping before its steps, and keeps the active game', async () => {
    installApi({ onboardingStep: 'filter-folder-poe1', onboardingSelectedGames: { poe1: true, poe2: true } })
    render(<AppWindow />)
    fireEvent.click(await screen.findByRole('button', { name: 'Skip setup' }))

    await screen.findByText("You're all set!")
    expect(ensureProfileForGame).toHaveBeenCalledWith(2)
    expect(setSetting).not.toHaveBeenCalledWith('poeVersion', expect.anything())
  })

  it('offers neither shortcut when the setup is reopened from Settings', async () => {
    installApi({ onboardingCompleted: true })
    render(<AppWindow />)
    fireEvent.click(await screen.findByRole('button', { name: /onboarding/i }))
    fireEvent.click(await screen.findByAltText('Path of Exile 2'))
    expect(screen.queryByRole('button', { name: 'Use defaults and finish' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText(/^Step 1 of/i)
    expect(screen.queryByRole('button', { name: 'Skip setup' })).toBeNull()
  })

  it('asks only for the hotkey and the login on the trade step', async () => {
    installApi({ onboardingStep: 'trade', onboardingSelectedGames: { poe1: true, poe2: false } })
    render(<AppWindow />)
    expect(await screen.findByText('Price check hotkey')).toBeInTheDocument()
    expect(screen.getByText('Trade site login')).toBeInTheDocument()
    expect(screen.queryByText('Results view')).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
  })
})
