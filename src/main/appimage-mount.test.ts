import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: true } }))
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: vi.fn(actual.spawn) }
})
import { holdAppImageMount } from './appimage-mount'

const MOUNT = '/tmp/.mount_ScalpeTest614'
const originalExecPath = process.execPath

afterEach(() => {
  process.execPath = originalExecPath
  vi.unstubAllEnvs()
  vi.mocked(spawn).mockClear()
})

// Runs the real shell, so it needs a Linux host.
describe.runIf(process.platform === 'linux')('holdAppImageMount', () => {
  it('outlives this process until the last process from the mount exits', async () => {
    const crashpad = spawn('bash', ['-c', 'read -r _'], { argv0: `${MOUNT}/chrome_crashpad_handler` })
    vi.mocked(spawn).mockClear()
    vi.stubEnv('APPIMAGE', '/opt/Scalpel.AppImage')
    process.execPath = `${MOUNT}/scalpel`
    holdAppImageMount()
    const holder = vi.mocked(spawn).mock.results[0].value as ChildProcess
    const released = once(holder, 'exit')

    // Closing the pipe is what the shell sees when this process exits.
    holder.stdin?.end()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(holder.exitCode).toBeNull()

    crashpad.stdin?.end()
    expect(await released).toEqual([0, null])
  })

  it('does nothing outside an AppImage', () => {
    vi.stubEnv('APPIMAGE', '')
    holdAppImageMount()
    expect(spawn).not.toHaveBeenCalled()
  })
})
