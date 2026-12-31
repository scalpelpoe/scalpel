import { describe, expect, it } from 'vitest'
import type { PlatformEnv } from '@platform/types'
import { niriSession } from './session'

const env = (platform: NodeJS.Platform, vars: Record<string, string | undefined> = {}): PlatformEnv => ({
  platform,
  env: vars,
  argv: ['scalpel'],
})

describe('niri session detection', () => {
  it('recognises NIRI_SOCKET', () => {
    expect(niriSession(env('linux', { NIRI_SOCKET: '/run/user/1000/niri.wayland-1.2109.sock' }))).toBe(true)
  })

  it('ignores non-Linux platforms even when niri variables leak in', () => {
    expect(niriSession(env('darwin', { NIRI_SOCKET: '/tmp/niri.sock' }))).toBe(false)
  })

  it('does not treat a leftover session socket file as a running niri', () => {
    expect(niriSession(env('linux', { XDG_RUNTIME_DIR: '/run/user/1000', XDG_SESSION_ID: '1' }))).toBe(false)
  })
})
