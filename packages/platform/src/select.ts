import { hyprlandVersionAtLeast, MIN_HYPRLAND } from './hyprland/policy'
import type { BackendId, PlatformEnv } from './types'

export function currentEnv(): PlatformEnv {
  return { platform: process.platform, env: process.env, argv: process.argv }
}

/** Arguments to relaunch Electron with before any window exists, or null to
 *  keep this process. Wayland sessions with layer-shell and a compatible input
 *  backend relaunch natively; the rest fall back to XWayland unless the user
 *  chose an Ozone platform explicitly. */
export function relaunchArgs(
  env: PlatformEnv,
  waylandSupported: () => boolean = () =>
    (require('./wayland/backend') as typeof import('./wayland/backend')).waylandLayerShellSupported(env),
): string[] | null {
  if (env.platform !== 'linux' || !env.env.WAYLAND_DISPLAY) return null
  if (env.argv.some((arg) => arg.startsWith('--ozone-platform='))) return null
  return [...env.argv.slice(1), waylandSupported() ? '--ozone-platform=wayland' : '--ozone-platform=x11']
}

/** Picks the backend for this process. `hyprlandVersion` returns
 *  `hyprctl -j version` output and is only called inside a Hyprland session.
 *  Hyprland is selected explicitly; other Wayland compositors are not treated
 *  as compatible with its IPC protocol and keep the X11 tracker. */
export function selectBackend(env: PlatformEnv, hyprlandVersion: () => string): BackendId {
  if (env.platform === 'win32') return 'windows'
  if (env.platform === 'darwin') return 'macos'
  if (env.platform !== 'linux') return 'x11'
  if (env.argv.includes('--ozone-platform=wayland')) return 'wayland'
  if (!env.env.HYPRLAND_INSTANCE_SIGNATURE) return 'x11'
  try {
    if (hyprlandVersionAtLeast(hyprlandVersion())) return 'hyprland'
    console.warn(`[hyprland] older than ${MIN_HYPRLAND.join('.')}; using the X11 overlay tracker`)
  } catch (error) {
    console.warn('[hyprland] version query failed; using the X11 overlay tracker:', String(error))
  }
  return 'x11'
}
