// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePanelView } from './usePanelView'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('usePanelView', () => {
  it('goes idle once the close has animated', () => {
    const { result } = renderHook(() => usePanelView())
    const onClosed = vi.fn()
    act(() => result.current.openView('regex'))
    act(() => result.current.closeView(onClosed))
    expect(result.current).toMatchObject({ view: 'regex', closing: true })
    act(() => vi.advanceTimersByTime(150))
    expect(result.current).toMatchObject({ view: 'idle', closing: false })
    expect(onClosed).toHaveBeenCalledOnce()
  })

  it.each(['dust', 'regex'] as const)('keeps %s open when it is asked for during a close', (next) => {
    const { result } = renderHook(() => usePanelView())
    act(() => result.current.openView('regex'))
    act(() => result.current.closeView())
    act(() => vi.advanceTimersByTime(60))
    act(() => result.current.openView(next))
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current).toMatchObject({ view: next, closing: false })
  })
})
