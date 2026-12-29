// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { App } from './App'

vi.mock('../plugins/use-activate-plugin', () => ({ useActivatePlugin: () => ({ captured: null, error: null }) }))

it('starts without the interactive region of the page before a reload', () => {
  const reportPanelRect = vi.fn()
  vi.stubGlobal('api', { reportPanelRect })
  render(<App pluginId="demo" />)
  expect(reportPanelRect).toHaveBeenCalledExactlyOnceWith([])
})
