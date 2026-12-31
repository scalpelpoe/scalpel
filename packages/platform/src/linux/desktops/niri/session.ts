import type { PlatformEnv } from '@platform/types'

/** True when this process runs inside a niri session. niri exports NIRI_SOCKET
 *  to the processes it starts, and `niri msg` needs it to reach the compositor. */
export function niriSession(env: PlatformEnv): boolean {
  return env.platform === 'linux' && Boolean(env.env.NIRI_SOCKET)
}
