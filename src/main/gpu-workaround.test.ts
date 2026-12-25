import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const appendSwitch = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ app: { commandLine: { appendSwitch } } }))

import { applyGpuWorkaround } from './gpu-workaround'

const realPlatform = process.platform
const setPlatform = (value: string): void => {
  Object.defineProperty(process, 'platform', { value, configurable: true })
}

describe('applyGpuWorkaround', () => {
  beforeEach(() => appendSwitch.mockClear())
  afterEach(() => setPlatform(realPlatform))

  it('turns GPU rasterization off on Windows when enabled', () => {
    setPlatform('win32')
    applyGpuWorkaround(true)
    expect(appendSwitch).toHaveBeenCalledExactlyOnceWith('disable-gpu-rasterization')
  })

  it.each([
    ['win32', false],
    ['win32', undefined],
    ['linux', true],
    ['darwin', true],
  ])('leaves it alone on %s with the setting %s', (platform, enabled) => {
    setPlatform(platform)
    applyGpuWorkaround(enabled)
    expect(appendSwitch).not.toHaveBeenCalled()
  })
})
