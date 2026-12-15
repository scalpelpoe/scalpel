import { spawn } from 'node:child_process'
import { app } from 'electron'

// The shell first closes the descriptors it inherited. One of them keeps this
// process's AppImage mount alive, so every restart would leak a mount. Closing
// descriptors above 9 needs bash, which the AppImage's AppRun script also needs.
// This process holds the other end of the shell's stdin, so `read` returns when
// it exits. Starting earlier would lose to this process's single-instance lock.
const EXEC_AFTER_PARENT_EXIT = `
for fd in /proc/self/fd/*; do
  fd=\${fd##*/}
  if ((fd > 2)); then exec {fd}>&-; fi
done
read -r _
exec "$0" "$@" </dev/null`

/** Start the app again once this process exits. The caller quits.
 *
 *  Packaged Linux builds avoid `app.relaunch()`: Electron starts its helper with
 *  `no_new_privs`, which the new process inherits. Setuid programs then run
 *  without root, so `fusermount` cannot mount the AppImage and `chrome-sandbox`
 *  aborts (#651). */
export function relaunchApp(args = process.argv.slice(1)): void {
  if (process.platform !== 'linux' || !app.isPackaged) {
    app.relaunch({ args })
    return
  }
  // The executable inside an AppImage lives on a temporary FUSE mount. Restart
  // the outer AppImage so the new process gets its own mount and ICU/resources.
  const execPath = process.env.APPIMAGE || process.execPath
  // stdout/stderr stay inherited so a terminal launch keeps its logs across the
  // Wayland relaunch at startup, as with `app.relaunch()`.
  const helper = spawn('bash', ['-c', EXEC_AFTER_PARENT_EXIT, execPath, ...args], {
    detached: true,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  // Without a listener a spawn failure is an uncaught exception in main.
  helper.on('error', (err) => console.warn('[relaunch] restart helper failed:', String(err)))
  // A helper that could not start (no bash on PATH) has no pid, and Node reports
  // the error only on a later tick, after callers using app.exit() are gone.
  // Fall back to Electron's relaunch: it may not mount the AppImage under
  // no_new_privs, but it is better than not restarting at all.
  if (helper.pid === undefined) {
    app.relaunch({ execPath, args })
    return
  }
  helper.unref()
}
