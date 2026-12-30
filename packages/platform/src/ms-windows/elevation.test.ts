import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ exec: vi.fn() }))
vi.mock('node:child_process', () => ({ execSync: mock.exec }))
import { isElevated } from './elevation'

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllGlobals())

const on = (platform: NodeJS.Platform) => vi.stubGlobal('process', { ...process, platform })

it.each(['linux', 'darwin'] as const)('is false on %s without running a command', (platform) => {
  on(platform)
  expect(isElevated()).toBe(false)
  expect(mock.exec).not.toHaveBeenCalled()
})

it('asks `net session` on Windows', () => {
  on('win32')
  expect(isElevated()).toBe(true)
  mock.exec.mockImplementationOnce(() => {
    throw new Error('access denied')
  })
  expect(isElevated()).toBe(false)
  expect(mock.exec).toHaveBeenCalledTimes(2)
})
