import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { app } from 'electron'

// $0 is the mount directory. This process holds the other end of the shell's
// stdin, so `read` returns once it is gone, however it ended.
const EXIT_AFTER_MOUNT_USERS = `
read -r _
while :; do
  in_use=
  for file in /proc/[0-9]*/cmdline; do
    command=
    IFS= read -r -d '' command 2>/dev/null <"$file"
    if [[ $command == "$0"/* ]]; then in_use=1; break; fi
  done
  [[ $in_use ]] || exit 0
  sleep 0.1
done`

/** Keep the AppImage mounted until every process started from it has exited.
 *
 *  The AppImage runtime unmounts when the last copy of a descriptor inherited by
 *  this process closes. Chromium's children do not get a copy, and Crashpad only
 *  exits after this process does. Its executable would be gone by then, and the
 *  next page it loads kills it with SIGBUS (#614). The shell here inherits the
 *  descriptor and holds it for them.
 *
 *  Call before `crashReporter.start()`, so the shell cannot inherit the Crashpad
 *  connection that tells the handler to exit. */
export function holdAppImageMount(): void {
  if (process.platform !== 'linux' || !app.isPackaged || !process.env.APPIMAGE) return
  // Detached, so Ctrl+C in a terminal does not stop it along with the app.
  const holder = spawn('bash', ['-c', EXIT_AFTER_MOUNT_USERS, dirname(process.execPath)], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  // Without a listener a spawn failure is an uncaught exception in main.
  holder.on('error', (err) => console.warn('[appimage] could not hold the mount:', String(err)))
  holder.unref()
}
