import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ app: { isPackaged: true, relaunch: vi.fn() } }))
vi.mock('electron', () => electron)
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: vi.fn(actual.spawn) }
})
import { relaunchApp } from './relaunch'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  electron.app.relaunch.mockClear()
  vi.mocked(spawn).mockClear()
  electron.app.isPackaged = true
})

// Runs the real shell, so it needs a Linux host.
describe.runIf(process.platform === 'linux')('relaunchApp in a packaged Linux build', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'scalpel-relaunch-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function fakeExecutable(name: string): { path: string; output: string } {
    const path = join(dir, name)
    const output = `${path}.out`
    writeFileSync(path, '#!/bin/sh\nprintf "%s\\n" "$@" > "$0.out"\n', { mode: 0o755 })
    return { path, output }
  }

  /** Closing the pipe is what the shell sees when this process exits. */
  async function simulateExit(): Promise<void> {
    const child = vi.mocked(spawn).mock.results[0].value as ChildProcess
    const exited = once(child, 'exit')
    child.stdin?.end()
    await exited
  }

  it('starts the outer AppImage with its arguments intact, only after this process exits', async () => {
    const appImage = fakeExecutable('Scalpel With Spaces.AppImage')
    vi.stubEnv('APPIMAGE', appImage.path)
    relaunchApp(['--ozone-platform=x11', 'two words', '$HOME'])
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(existsSync(appImage.output)).toBe(false)

    await simulateExit()
    expect(readFileSync(appImage.output, 'utf8')).toBe('--ozone-platform=x11\ntwo words\n$HOME\n')
    expect(electron.app.relaunch).not.toHaveBeenCalled()
  })

  it('starts the current executable when not running from an AppImage', async () => {
    const executable = fakeExecutable('scalpel')
    vi.stubEnv('APPIMAGE', '')
    const originalExecPath = process.execPath
    process.execPath = executable.path
    try {
      relaunchApp(['--ozone-platform=x11'])
    } finally {
      process.execPath = originalExecPath
    }
    await simulateExit()
    expect(readFileSync(executable.output, 'utf8')).toBe('--ozone-platform=x11\n')
  })

  it('falls back to the Electron relaunch when bash cannot start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('APPIMAGE', '/opt/Scalpel.AppImage')
    vi.stubEnv('PATH', dir)
    relaunchApp(['--flag'])
    expect(electron.app.relaunch).toHaveBeenCalledWith({ execPath: '/opt/Scalpel.AppImage', args: ['--flag'] })

    // Node reports the failure on a later tick; it must not go unhandled.
    const child = vi.mocked(spawn).mock.results[0].value as ChildProcess
    await once(child, 'error')
    expect(warn).toHaveBeenCalledWith('[relaunch] restart helper failed:', expect.stringContaining('ENOENT'))
  })
})

describe('relaunchApp elsewhere', () => {
  it('does not use inherited AppImage variables in development', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
    vi.stubEnv('APPIMAGE', '/another-app.AppImage')
    electron.app.isPackaged = false
    relaunchApp(['.'])
    expect(electron.app.relaunch).toHaveBeenCalledWith({ args: ['.'] })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('uses the Electron relaunch on Windows', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    relaunchApp(['--flag'])
    expect(electron.app.relaunch).toHaveBeenCalledWith({ args: ['--flag'] })
    expect(spawn).not.toHaveBeenCalled()
  })
})
