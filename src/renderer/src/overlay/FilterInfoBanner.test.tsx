// @vitest-environment jsdom
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { FilterSyncStatus } from '@shared/filter-sync'
import { m } from '@shared/paraglide/messages.js'
import { FilterInfoBanner } from './FilterInfoBanner'
import { useFilterSync } from './useFilterSync'

const IDLE: FilterSyncStatus = { hasOnlineSource: true, updateAvailable: false, phase: 'idle' }

let status: FilterSyncStatus
let emit: (next: FilterSyncStatus) => void

const api = {
  getOnlineSyncStatus: vi.fn(async () => status),
  onOnlineSyncState: vi.fn((cb: (s: FilterSyncStatus) => void) => {
    emit = (next) => {
      status = next
      act(() => cb(next))
    }
    return () => {}
  }),
  onOnlineFilterChanged: vi.fn(() => () => {}),
  checkForOnlineUpdate: vi.fn(async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true })),
  quickUpdateFilter: vi.fn(
    async (): Promise<Awaited<ReturnType<typeof window.api.quickUpdateFilter>>> => ({ ok: true }),
  ),
}

function Banner({ filterPath }: { filterPath: string }): JSX.Element {
  const filterSync = useFilterSync(filterPath)
  return (
    <div data-locked={filterSync.locked}>
      <FilterInfoBanner filterPath={filterPath} filterSync={filterSync} />
    </div>
  )
}

function show(initial: Partial<FilterSyncStatus> = {}, filterPath = 'C:/x/.5regular-local.filter'): HTMLElement {
  status = { ...IDLE, ...initial }
  return render(<Banner filterPath={filterPath} />).container.firstElementChild as HTMLElement
}

const stats = (userOnly: number) => ({
  unchanged: 0,
  upstreamOnly: 0,
  userOnly,
  bothChanged: 0,
  added: 0,
  removed: 0,
})

beforeEach(() => {
  vi.clearAllMocks()
  ;(window as unknown as { api: unknown }).api = api
})

describe('FilterInfoBanner', () => {
  it('asks to load the filter when its online source is unknown, and rechecks on click', async () => {
    show({ hasOnlineSource: false })
    const prompt = await screen.findByText(m.filterbanner_load_online_to_sync({ name: '.5regular' }))
    expect(screen.queryByText(m.filterbanner_check_for_updates())).toBeNull()
    api.getOnlineSyncStatus.mockClear()
    fireEvent.click(prompt)
    expect(api.getOnlineSyncStatus).toHaveBeenCalled()
  })

  it('has no actions for a hand-made filter', async () => {
    show({ hasOnlineSource: false }, 'C:/x/myfilter.filter')
    await act(async () => {})
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers a sync when an update is detected', async () => {
    show()
    await screen.findByText(m.filterbanner_check_for_updates())
    emit({ ...IDLE, updateAvailable: true })
    expect(screen.getByText(m.filterbanner_update_available())).toBeTruthy()
    fireEvent.click(screen.getByText(m.filterbanner_sync()))
    await act(async () => {})
    expect(api.checkForOnlineUpdate).toHaveBeenCalledTimes(1)
  })

  it('locks edits from sync to apply', async () => {
    const root = show()
    await screen.findByText(m.filterbanner_check_for_updates())
    expect(root.dataset.locked).toBe('false')
    emit({ ...IDLE, phase: 'syncing' })
    expect(root.dataset.locked).toBe('true')
    emit({ ...IDLE, phase: 'ready' })
    expect(screen.getByText(m.filterbanner_apply_update())).toBeTruthy()
    expect(screen.getByText(m.filterbanner_edits_paused())).toBeTruthy()
    expect(root.dataset.locked).toBe('true')
  })

  it.each([
    ['current', m.filterbanner_up_to_date],
    ['failed', m.filterbanner_download_failed],
    ['applied', m.filterbanner_not_switched_back],
  ] as const)('offers to switch back when %s', async (phase, text) => {
    show({ phase })
    await screen.findByText(text())
    fireEvent.click(screen.getByText(m.filterbanner_switch_back()))
    await act(async () => {})
    expect(api.quickUpdateFilter).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ ok: true, stats: stats(2), unresolved: ['gone'] }, () => m.filterbanner_edits_not_reapplied_one({ count: 1 })],
    [{ ok: true, stats: stats(2), unresolved: ['a', 'b'] }, () => m.filterbanner_edits_not_reapplied({ count: 2 })],
    [{ ok: true, stats: stats(1), unresolved: [] }, () => m.filterbanner_changes_reapplied_one({ changes: 1 })],
    [{ ok: true, stats: stats(2), unresolved: [] }, () => m.filterbanner_changes_reapplied({ changes: 2 })],
    [{ ok: true, stats: stats(0), unresolved: [] }, () => m.filterbanner_filter_updated()],
    [{ ok: false, error: 'x' }, () => m.filterbanner_action_failed()],
  ])('reports the result of applying (%#)', async (result, text) => {
    show({ phase: 'ready' })
    api.quickUpdateFilter.mockResolvedValueOnce(result)
    fireEvent.click(await screen.findByText(m.filterbanner_apply_update()))
    await screen.findByText(text())
  })
})
