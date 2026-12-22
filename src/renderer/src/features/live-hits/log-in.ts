let running: Promise<void> | null = null

/** Opens the trade site's login window, and resolves when it has closed. A second call while it is open
 *  waits for the same window. Never rejects: when it fails, the user is still logged out. */
export function logInToTrade(): Promise<void> {
  running ??= logIn().finally(() => {
    running = null
  })
  return running
}

async function logIn(): Promise<void> {
  try {
    await window.api.poeLogin()
    // The login window doesn't check the login itself, and the app sees the change only then.
    await window.api.poeCheckAuth()
  } catch {
    // Still logged out: the button stays.
  }
}
