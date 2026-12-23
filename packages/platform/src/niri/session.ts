import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { PlatformEnv } from '../types'

/** niri exports NIRI_SOCKET to every process it starts, which is what
 *  distinguishes it from the other Wayland compositors. */
function niriSocketFromEnv(env: PlatformEnv): string | null {
  const socket = env.env.NIRI_SOCKET
  return socket ? socket : null
}

/** The IPC socket niri creates for the session. */
export function niriSocketPath(env: PlatformEnv): string | null {
  const runtimeDir = env.env.XDG_RUNTIME_DIR
  const sessionId = env.env.XDG_SESSION_ID
  if (!runtimeDir || !sessionId) return null
  return join(runtimeDir, `niri.wayland-${sessionId}`)
}

/** True when this process runs inside a niri session.
 *
 *  A process started outside niri's own tree - a desktop entry, a systemd user
 *  unit - inherits neither NIRI_SOCKET nor the session id, so the runtime
 *  directory is scanned for niri's socket instead. */
export function niriSession(env: PlatformEnv): boolean {
  if (env.platform !== 'linux') return false
  if (niriSocketFromEnv(env)) return true
  const runtimeDir = env.env.XDG_RUNTIME_DIR
  if (!runtimeDir) return false
  const sessionSocket = niriSocketPath(env)
  if (sessionSocket && existsSync(sessionSocket)) return true
  try {
    return readdirSync(runtimeDir).some((entry) => entry.startsWith('niri.wayland-'))
  } catch {
    return false
  }
}
