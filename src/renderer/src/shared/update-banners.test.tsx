// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { GITHUB_REPO_URL } from '@shared/endpoints'
import type { UpdateState } from '@shared/contracts/updates'
import { UpdateBanner } from './UpdateBanner'
import { useUpdateSubscription } from './use-update-state'
import { UpdateAvailableBanner } from './UpdateAvailableBanner'

const onDownload = vi.fn()
const onRestart = vi.fn()
const props = { version: '1.0.5-rc2', progress: null, ready: false, onDownload, onRestart }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  { progress: null, ready: false },
  { progress: 50, ready: false },
  { progress: null, ready: true },
])('offers manual updates on managed Linux even with stale state: %j', (state) => {
  const openExternal = vi.fn()
  window.api = { openExternal } as unknown as typeof window.api
  render(<UpdateAvailableBanner {...props} {...state} platform="linux" requiresInstaller />)
  expect(screen.getByText(/1.0.5-rc2/)).toBeInTheDocument()
  expect(screen.getByText(/AppImage.*package manager/)).toBeInTheDocument()
  expect(screen.getAllByRole('button')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'View release' }))
  expect(openExternal).toHaveBeenCalledWith(`${GITHUB_REPO_URL}/releases/tag/v1.0.5-rc2`)
  expect(onDownload).not.toHaveBeenCalled()
  expect(onRestart).not.toHaveBeenCalled()
})

it('offers only a manual update on macOS', () => {
  render(<UpdateAvailableBanner {...props} platform="darwin" requiresInstaller ready />)
  expect(screen.getByText(/Applications folder/)).toBeInTheDocument()
  expect(screen.getAllByRole('button')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'View release' })).toBeInTheDocument()
})

it('opens the exact Windows installer release even on a prerelease channel', () => {
  const openExternal = vi.fn()
  window.api = { openExternal } as unknown as typeof window.api
  render(<UpdateAvailableBanner {...props} platform="win32" requiresInstaller ready />)
  expect(screen.getByText(/Scalpel-Setup.exe/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'View release' }))
  expect(openExternal).toHaveBeenCalledWith(`${GITHUB_REPO_URL}/releases/tag/v1.0.5-rc2`)
  expect(onRestart).not.toHaveBeenCalled()
})

it.each(['win32', 'linux'] as const)('keeps the %s download and restart actions for supported packages', (platform) => {
  const { rerender } = render(<UpdateAvailableBanner {...props} platform={platform} requiresInstaller={false} />)
  fireEvent.click(screen.getByRole('button', { name: 'Update' }))
  expect(onDownload).toHaveBeenCalledOnce()
  rerender(<UpdateAvailableBanner {...props} platform={platform} requiresInstaller={false} ready />)
  fireEvent.click(screen.getByRole('button', { name: 'Restart' }))
  expect(onRestart).toHaveBeenCalledOnce()
})

it('follows main through download, manual fallback and withdrawal even if the opening snapshot arrives late', async () => {
  const available: UpdateState = {
    updateVersion: props.version,
    requiresInstaller: false,
    updateProgress: null,
    updateReady: false,
    installing: false,
    brickedRelease: null,
  }
  let emit!: (state: UpdateState) => void
  let resolve!: (state: UpdateState) => void
  const getUpdateState = () =>
    new Promise<UpdateState>((r) => {
      resolve = r
    })
  window.api = {
    getUpdateState,
    onUpdateState(cb: typeof emit) {
      emit = cb
      return vi.fn()
    },
    onUpdateApplied: () => vi.fn(),
    downloadUpdate: onDownload,
  } as unknown as typeof window.api
  renderHook(useUpdateSubscription)
  render(<UpdateBanner platform="linux" />)
  act(() => emit(available))
  fireEvent.click(screen.getByRole('button', { name: 'Update' }))
  expect(onDownload).toHaveBeenCalledOnce()
  act(() => emit({ ...available, updateProgress: 0 }))
  expect(screen.getByText(/0%/)).toBeInTheDocument()
  act(() => emit({ ...available, requiresInstaller: true }))
  expect(screen.getByRole('button', { name: 'View release' })).toBeInTheDocument()
  act(() => emit({ ...available, updateVersion: null }))
  await act(async () => resolve(available))
  expect(screen.queryByRole('button')).toBeNull()
})
