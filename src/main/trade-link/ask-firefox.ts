import { m } from '@shared/paraglide/messages.js'
import { BrowserWindow, dialog } from 'electron'

/** Asks the user to let a new Firefox install connect. Closing the question counts as Deny. */
export async function askAboutFirefox(): Promise<boolean> {
  // The user is in Firefox when this comes up. A window Scalpel opens from behind stays behind, so the
  // question belongs to an invisible window that is always on top.
  const parent = new BrowserWindow({
    width: 1,
    height: 1,
    center: true,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
  })
  try {
    if (process.platform === 'win32') parent.showInactive()
    const { response } = await dialog.showMessageBox(parent, {
      type: 'question',
      buttons: [m.trade_link_ask_allow(), m.trade_link_ask_deny()],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'Scalpel',
      message: m.trade_link_ask_message(),
      detail: m.trade_link_ask_detail(),
    })
    return response === 0
  } finally {
    if (!parent.isDestroyed()) parent.destroy()
  }
}
