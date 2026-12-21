import { app, Tray, Menu, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type Store from 'electron-store'
import type { AppSettings, GameVariant } from '@shared/types'
import { m } from '@shared/paraglide/messages.js'
import { PROFILE_VERSION_KEY } from '../profiles/profile-settings'
import { getGameSwitchCoordinator } from '../experimental'
import { createAndOpenBugReport, recordMainDiagnostic } from '../diagnostics'

function resolveAppIconPath(iconExt: 'icon.ico' | 'icon.png'): string | null {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, iconExt)]
    : [
        join(app.getAppPath(), 'resources', iconExt),
        join(process.cwd(), 'resources', iconExt),
        join(__dirname, '../../resources', iconExt),
      ]

  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

function getAppIcon(): Electron.NativeImage {
  const iconExt = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  const iconPath = resolveAppIconPath(iconExt)
  if (!iconPath) {
    recordMainDiagnostic('tray-icon', new Error(`Unable to resolve tray icon ${iconExt}`))
    return nativeImage.createEmpty()
  }
  const icon = nativeImage.createFromPath(iconPath)
  if (process.platform !== 'darwin') return icon
  // The menu bar draws images at their own size: 18pt, plus a 2x Retina version.
  const menuBarIcon = icon.resize({ width: 18, height: 18, quality: 'best' })
  menuBarIcon.addRepresentation({
    scaleFactor: 2,
    buffer: icon.resize({ width: 36, height: 36, quality: 'best' }).toPNG(),
  })
  return menuBarIcon
}

export interface TrayDeps {
  store: Store<AppSettings>
  showAppWindow: () => void
}

export interface TrayHandle {
  refreshMenu(): void
}

let tray: Tray | null = null
let currentDeps: TrayDeps | null = null

function buildMenu(): Menu {
  if (!currentDeps) return new Menu()
  const { store, showAppWindow } = currentDeps
  const current = store.get(PROFILE_VERSION_KEY) === 2 ? 2 : 1
  const other: GameVariant = current === 1 ? 2 : 1

  return Menu.buildFromTemplate([
    { label: m.tray_current_game({ game: current }), enabled: false },
    {
      label: m.tray_switch_game({ game: other }),
      click: () => getGameSwitchCoordinator(store).requestGameSwitch(store, other),
    },
    { type: 'separator' },
    {
      label: m.tray_settings(),
      click: () => showAppWindow(),
    },
    {
      label: m.tray_report_bug(),
      click: () => {
        createAndOpenBugReport().catch((err) => recordMainDiagnostic('bug-report', err))
      },
    },
    { type: 'separator' },
    { label: m.tray_quit(), click: () => app.quit() },
  ])
}

export function refreshTrayMenu(): void {
  tray?.setContextMenu(buildMenu())
}

export function createTray(deps: TrayDeps): void {
  currentDeps = deps

  const icon = getAppIcon()
  tray = new Tray(icon)
  tray.setToolTip('Scalpel')
  tray.setContextMenu(buildMenu())

  // A click opens the menu on macOS, which has its own Settings item.
  if (process.platform !== 'darwin') tray.on('click', () => deps.showAppWindow())
}
