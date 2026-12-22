import { app } from 'electron'

// Only unpacked builds may use the stripped-down E2E runtime or a test profile.
export const IS_E2E = !app.isPackaged && process.env.SCALPEL_E2E === '1'

if (!app.isPackaged) {
  const userData = IS_E2E ? process.env.SCALPEL_E2E_USER_DATA : process.env.SCALPEL_USER_DATA_DIR
  if (userData) app.setPath('userData', userData)
}

// The lock belongs to the selected profile. At this point there are no windows
// or services to shut down. app.quit() would still let ready callbacks run and
// open the other instance's Chromium caches on Windows.
if (!IS_E2E && !app.requestSingleInstanceLock()) {
  console.warn('[startup] Scalpel is already running or its profile is locked. Closing this instance.')
  app.exit(0)
}
