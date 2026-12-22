// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DiagnosticErrorBoundary } from './diagnostics'

function BrokenPanel(): never {
  throw new Error('broken panel')
}

describe('renderer crash fallback', () => {
  const preventExpectedError = (event: ErrorEvent): void => {
    if (event.error?.message === 'broken panel') event.preventDefault()
  }

  beforeEach(() => {
    window.addEventListener('error', preventExpectedError)
    vi.stubGlobal('api', { reportRendererError: vi.fn() })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers()
  })

  afterEach(() => {
    window.removeEventListener('error', preventExpectedError)
    cleanup()
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    'overlay',
    'whiteboard',
    'secondary-overlay-canvas',
    'plugin-overlay',
  ] as const)('reports a failed %s without painting the crash screen or a dev toast', (source) => {
    const { container } = render(
      <DiagnosticErrorBoundary source={source}>
        <BrokenPanel />
      </DiagnosticErrorBoundary>,
    )
    expect(container.childElementCount).toBe(0)
    expect(document.getElementById('scalpel-dev-error-toast')).toBeNull()
    expect(window.api.reportRendererError).toHaveBeenCalledWith(
      expect.objectContaining({
        source,
        kind: 'react-boundary',
        error: expect.objectContaining({ message: 'broken panel' }),
      }),
    )
  })

  it('keeps the reload screen in the normal app window', () => {
    const { getByRole } = render(
      <DiagnosticErrorBoundary source="app">
        <BrokenPanel />
      </DiagnosticErrorBoundary>,
    )
    expect(getByRole('button', { name: 'Reload' })).toBeTruthy()
  })
})
