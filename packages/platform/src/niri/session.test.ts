import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { niriSession, niriSocketPath } from './session'
import type { PlatformEnv } from '../types'

const env = (vars: Record<string, string | undefined>, platform: NodeJS.Platform = 'linux'): PlatformEnv => ({
  platform,
  env: vars,
  argv: ['scalpel'],
})

const tempDirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'scalpel-niri-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('niri session detection', () => {
  it('recognizes a session from the socket niri exports', () => {
    expect(niriSession(env({ NIRI_SOCKET: '/run/user/1000/niri.wayland-2' }))).toBe(true)
  })

  it('finds the session socket in the runtime directory', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'niri.wayland-2'), '')
    expect(niriSession(env({ XDG_RUNTIME_DIR: dir, XDG_SESSION_ID: '2' }))).toBe(true)
    expect(niriSession(env({ XDG_RUNTIME_DIR: dir }))).toBe(true)
  })

  it('ignores a runtime directory without a niri socket', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'wayland-0'), '')
    expect(niriSession(env({ XDG_RUNTIME_DIR: dir }))).toBe(false)
  })

  it('ignores the socket on other platforms', () => {
    expect(niriSession(env({ NIRI_SOCKET: '/run/user/1000/niri.wayland-2' }, 'win32'))).toBe(false)
  })

  it('has no session without a socket and without a runtime directory', () => {
    expect(niriSession(env({}))).toBe(false)
  })

  it('points at the socket niri creates for the session', () => {
    expect(niriSocketPath(env({ XDG_RUNTIME_DIR: '/run/user/1000', XDG_SESSION_ID: '2' }))).toBe(
      join('/run/user/1000', 'niri.wayland-2'),
    )
    expect(niriSocketPath(env({ XDG_RUNTIME_DIR: '/run/user/1000' }))).toBeNull()
  })
})
