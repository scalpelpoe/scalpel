// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { StreamOverview } from '@shared/contracts/stream'
import { DEFAULT_STREAM_SETTINGS } from '@shared/contracts/stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StreamSection } from './StreamSection'

function overview(patch: Partial<StreamOverview> = {}): StreamOverview {
  return {
    settings: { ...DEFAULT_STREAM_SETTINGS },
    publisher: {
      phase: 'off',
      character: null,
      lastPushUtc: null,
      sourceUpdatedUtc: null,
      version: null,
      error: null,
      warnings: [],
      patchedSlots: [],
      capturedGear: null,
    },
    characterKeySet: false,
    characterKeyUrl: 'https://exilecompass.com/scalpel',
    profile: null,
    profileError: null,
    publicUrl: null,
    obsUrl: null,
    ...patch,
  }
}

const enabled = (patch: Partial<StreamOverview> = {}): StreamOverview =>
  overview({
    settings: { ...DEFAULT_STREAM_SETTINGS, enabled: true, profileId: 'p1', poeAccount: 'aer0__' },
    profile: {
      profileId: 'p1',
      state: 'live',
      hideCharacterName: false,
      slug: null,
      twitch: null,
      head: null,
    },
    ...patch,
  })

let api: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  api = {
    streamGetOverview: vi.fn(async () => overview()),
    onStreamOverview: vi.fn(() => () => {}),
    streamEnable: vi.fn(async () => enabled()),
    streamDisable: vi.fn(async () => overview()),
    streamListCharacters: vi.fn(async () => [
      { account: 'aer0_-2690', name: 'GassiusClay', league: 'Forbidden Rites', level: 95 },
    ]),
    streamPairingCode: vi.fn(async () => ({ code: 'AB3D5F7H', expiresUtc: '2026-09-29T12:10:00Z' })),
    streamUpdateSettings: vi.fn(async () => enabled()),
    streamPushNow: vi.fn(async () => enabled()),
    streamDeleteProfile: vi.fn(async () => overview()),
    streamClearCapturedGear: vi.fn(async () => enabled()),
    streamSetCharacterKey: vi.fn(async () => enabled({ characterKeySet: true })),
    openExternal: vi.fn(async () => undefined),
  }
  ;(window as unknown as { api: typeof api }).api = api
})

describe('setup guide', () => {
  it('opens the website walkthrough', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    fireEvent.click(await screen.findByText('Setup guide'))
    expect(api.openExternal).toHaveBeenCalledWith('https://scalpel.fourth.party/faq#stream-setup')
  })
})

describe('character key', () => {
  it('stores a pasted key and shows the connection', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    const box = await screen.findByPlaceholderText('Paste your Scalpel key here')
    fireEvent.change(box, { target: { value: '  ecs_abc  ' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(api.streamSetCharacterKey).toHaveBeenCalledWith('ecs_abc'))
    expect(await screen.findByText('Connected through ExileCompass')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Paste your Scalpel key here')).toBeNull()
  })

  it('keeps a refused key in the box and shows why', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    api.streamSetCharacterKey.mockRejectedValue(new Error("ExileCompass doesn't recognise your key."))
    render(<StreamSection />)
    const box = await screen.findByPlaceholderText('Paste your Scalpel key here')
    fireEvent.change(box, { target: { value: 'nope' } })
    fireEvent.blur(box)
    expect(await screen.findByText("ExileCompass doesn't recognise your key.")).toBeInTheDocument()
    expect(box).toHaveValue('nope')
  })

  it('opens the key page and removes a stored key', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    const { unmount } = render(<StreamSection />)
    fireEvent.click(await screen.findByText('Get a key'))
    expect(api.openExternal).toHaveBeenCalledWith('https://exilecompass.com/scalpel')
    unmount()

    api.streamGetOverview.mockResolvedValue(enabled({ characterKeySet: true }))
    api.streamSetCharacterKey.mockResolvedValue(enabled())
    render(<StreamSection />)
    fireEvent.click(await screen.findByText('Remove key'))
    await waitFor(() => expect(api.streamSetCharacterKey).toHaveBeenCalledWith(null))
  })

  it('lists characters from the key when no account is typed', async () => {
    api.streamGetOverview.mockResolvedValue(
      enabled({
        settings: { ...DEFAULT_STREAM_SETTINGS, enabled: true, profileId: 'p1', poeAccount: '' },
        characterKeySet: true,
      }),
    )
    render(<StreamSection />)
    await waitFor(() => expect(api.streamListCharacters).toHaveBeenCalled())
  })
})

describe('StreamSection', () => {
  it('shows the steps in order while off, with the later ones locked and no optional settings', async () => {
    render(<StreamSection />)
    await screen.findByText(/Share my PoE2 gear/)
    const steps = screen.getAllByRole('listitem')
    expect(steps.map((s) => s.querySelector('fieldset > div')?.textContent)).toEqual([
      'Turn on Scalpel Stream',
      'Connect your Path of Exile account',
      'Add the Twitch extension',
      'Link your channel',
    ])
    expect(screen.getByText('Get a key')).toBeDisabled()
    expect(screen.getByText('Open extension')).toBeDisabled()
    expect(screen.getByText('Get pairing code')).toBeDisabled()
    expect(screen.queryByText('Optional')).toBeNull()
    expect(screen.queryByText('Path of Exile account')).toBeNull()
  })

  it('checks off each finished step', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    const { unmount } = render(<StreamSection />)
    await screen.findByText('Optional')
    expect(screen.getAllByLabelText('Done')).toHaveLength(1)
    unmount()

    api.streamGetOverview.mockResolvedValue(
      enabled({
        characterKeySet: true,
        profile: {
          profileId: 'p1',
          state: 'live',
          hideCharacterName: false,
          slug: 'aer0__',
          twitch: { channelId: '123', login: 'aer0__' },
          head: null,
        },
      }),
    )
    render(<StreamSection />)
    await screen.findByText('Optional')
    expect(screen.getAllByLabelText('Done')).toHaveLength(4)
  })

  it('opens the extension on Twitch', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    fireEvent.click(await screen.findByText('Open extension'))
    expect(api.openExternal).toHaveBeenCalledWith(
      expect.stringContaining('https://dashboard.twitch.tv/extensions/0z0lbczjyn280fg37qzfd8fjbcs53d'),
    )
  })

  it('keeps sharing on and says why when the gear could not be hidden', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    api.streamDisable.mockRejectedValue(new Error("Couldn't hide your gear, so sharing is still on: unreachable"))
    render(<StreamSection />)
    fireEvent.click(await screen.findByText(/Share my PoE2 gear/))
    const error = await screen.findByText(/Couldn't hide your gear/)
    expect(screen.getAllByRole('listitem')[0]).toContainElement(error)
    expect(screen.getByText('Optional')).toBeInTheDocument()
  })

  it('shows an error inside the step that failed', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    api.streamPairingCode.mockRejectedValue(new Error('Scalpel Stream unreachable'))
    render(<StreamSection />)
    fireEvent.click(await screen.findByText('Get pairing code'))
    const error = await screen.findByText('Scalpel Stream unreachable')
    expect(screen.getAllByRole('listitem')[3]).toContainElement(error)
  })

  it('enables and then offers pairing', async () => {
    render(<StreamSection />)
    fireEvent.click(await screen.findByText(/Share my PoE2 gear/))
    await waitFor(() => expect(api.streamEnable).toHaveBeenCalled())
    await screen.findByText('Path of Exile account')
    fireEvent.click(screen.getByText('Get pairing code'))
    await screen.findByText('AB3D5F7H')
    expect(screen.getByText('This code expires in 10 minutes.')).toBeInTheDocument()
  })

  it('shows the linked channel and copyable links once paired', async () => {
    api.streamGetOverview.mockResolvedValue(
      enabled({
        profile: {
          profileId: 'p1',
          state: 'live',
          hideCharacterName: false,
          slug: 'aer0__',
          twitch: { channelId: '123', login: 'aer0__' },
          head: { version: 3, publishedUtc: '2026-09-29T12:00:00Z' },
        },
        publicUrl: 'https://live.scalpel.fourth.party/aer0__',
        obsUrl: 'https://live.scalpel.fourth.party/aer0__/obs',
      }),
    )
    render(<StreamSection />)
    await screen.findByText('Linked to aer0__')
    expect(screen.queryByText('Get pairing code')).toBeNull()
    // Each link has its own title above its box, which holds just the URL.
    expect(screen.getByText('Public page link')).toBeInTheDocument()
    expect(screen.getByText('https://live.scalpel.fourth.party/aer0__')).toBeInTheDocument()
    expect(screen.getByText('OBS browser source link')).toBeInTheDocument()
    expect(screen.getByText('https://live.scalpel.fourth.party/aer0__/obs')).toBeInTheDocument()
    expect(screen.queryByText('Links')).toBeNull()
  })

  it('saves the Path of Exile account on blur and lists characters to pin', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    const input = (await screen.findByPlaceholderText('Name#1234')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://poe.ninja/poe2/profile/Other-1234' } })
    fireEvent.blur(input)
    await waitFor(() =>
      expect(api.streamUpdateSettings).toHaveBeenCalledWith({
        poeAccount: 'https://poe.ninja/poe2/profile/Other-1234',
      }),
    )
    await waitFor(() => expect(api.streamListCharacters).toHaveBeenCalled())
  })

  it('saves once on Enter and shows the normalized account', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    api.streamUpdateSettings.mockResolvedValue(
      enabled({ settings: { ...DEFAULT_STREAM_SETTINGS, enabled: true, profileId: 'p1', poeAccount: 'Other#1234' } }),
    )
    render(<StreamSection />)
    const input = (await screen.findByPlaceholderText('Name#1234')) as HTMLInputElement
    input.focus()
    fireEvent.change(input, { target: { value: 'https://poe.ninja/poe2/profile/Other-1234' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(input.value).toBe('Other#1234'))
    fireEvent.blur(input)
    expect(api.streamUpdateSettings).toHaveBeenCalledTimes(1)
  })

  it('offers the filters link toggle only once there is an account', async () => {
    api.streamGetOverview.mockResolvedValue(
      enabled({ settings: { ...DEFAULT_STREAM_SETTINGS, enabled: true, profileId: 'p1', poeAccount: '' } }),
    )
    const { unmount } = render(<StreamSection />)
    await screen.findByText('Build guide link')
    expect(screen.queryByText('Link my item filters')).toBeNull()
    unmount()

    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    // The box under the heading is the click target.
    fireEvent.click((await screen.findByText('Link my item filters')).nextElementSibling as Element)
    await waitFor(() => expect(api.streamUpdateSettings).toHaveBeenCalledWith({ linkItemFilters: false }))
  })

  it('saves the build guide link on blur and keeps the draft when main refuses it', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    api.streamUpdateSettings.mockRejectedValueOnce(
      new Error("my build isn't a web address. Paste the guide's full link."),
    )
    render(<StreamSection />)
    const input = (await screen.findByPlaceholderText('YouTube video or guide URL')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'my build' } })
    fireEvent.blur(input)
    await screen.findByText(/isn't a web address/)
    expect(input.value).toBe('my build')
    expect(api.streamUpdateSettings).toHaveBeenCalledWith({ buildGuideUrl: 'my build' })
  })

  it('picks up a broadcast account when the user has not edited the field', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    await screen.findByPlaceholderText('Name#1234')
    const [broadcast] = api.onStreamOverview.mock.calls[0]
    act(() => {
      broadcast(
        enabled({ settings: { ...DEFAULT_STREAM_SETTINGS, enabled: true, profileId: 'p1', poeAccount: 'Auto#5678' } }),
      )
    })
    await waitFor(() => expect((screen.getByPlaceholderText('Name#1234') as HTMLInputElement).value).toBe('Auto#5678'))
  })

  it('surfaces publisher problems and pushes on demand', async () => {
    api.streamGetOverview.mockResolvedValue(
      enabled({
        publisher: {
          phase: 'error',
          character: null,
          lastPushUtc: null,
          sourceUpdatedUtc: null,
          version: null,
          error: 'poe.ninja unreachable',
          warnings: [],
          patchedSlots: [],
          capturedGear: null,
        },
      }),
    )
    render(<StreamSection />)
    await screen.findByText(/Problem: poe.ninja unreachable/)
    fireEvent.click(screen.getByText('Push now'))
    await waitFor(() => expect(api.streamPushNow).toHaveBeenCalled())
  })

  it('asks twice before removing the stream profile', async () => {
    api.streamGetOverview.mockResolvedValue(enabled())
    render(<StreamSection />)
    fireEvent.click(await screen.findByText('Remove my Scalpel Stream data'))
    expect(api.streamDeleteProfile).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(/Click again to remove/))
    await waitFor(() => expect(api.streamDeleteProfile).toHaveBeenCalled())
  })

  it('shows IPC errors without the Electron prefix', async () => {
    api.streamEnable.mockRejectedValue(
      new Error("Error invoking remote method 'stream:enable': Error: Scalpel Stream unreachable"),
    )
    render(<StreamSection />)
    fireEvent.click(await screen.findByText(/Share my PoE2 gear/))
    await screen.findByText('Scalpel Stream unreachable')
  })
})
