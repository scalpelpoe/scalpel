import { join } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import type { ScalpelE2EApp } from './electron'
import en from '../../../messages/en.json'

// Use the real renderer and preload with synthetic game geometry. E2E runs
// without the native tracker, so no game or user settings are needed.
export async function openOverlay(
  { app }: ScalpelE2EApp,
  resizable = true,
  width = 1280,
  height = 720,
  labels: Pick<typeof en, 'regex_tab_waystones' | 'overlay_width'> = en,
) {
  const opening = app.waitForEvent('window')
  await app.evaluate(
    async ({ BrowserWindow }, { dir, width, height }) => {
      const win = new BrowserWindow({
        width,
        height,
        frame: false,
        webPreferences: { preload: `${dir}/preload/index.js`, sandbox: false, contextIsolation: true },
      })
      await win.loadFile(`${dir}/renderer/index.html`)
    },
    { dir: join(process.cwd(), 'out'), width, height },
  )
  const page = await opening
  const panel = page.getByTestId('overlay-panel')
  await expect(panel).toBeAttached()
  const win = await app.browserWindow(page)
  const send = async (channel: string, ...args: unknown[]) =>
    win.evaluate((w, event) => w.webContents.send(event.channel, ...event.args), { channel, args })
  // The tools mount hidden before the game attaches, as on a normal launch.
  await send('poe-version', 2)
  await expect(page.getByRole('button', { name: labels.regex_tab_waystones, includeHidden: true })).toBeAttached()
  await send('game-bounds', { gameWidth: width, gameHeight: height, sidebarWidth: Math.round(height * 0.6166) })
  await send('open-view', 'regex')
  await expect(panel.getByRole('button', { name: labels.regex_tab_waystones, exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: labels.overlay_width })).toHaveCount(resizable ? 1 : 0)
  const saved = () => page.evaluate(async () => (await window.api.getSettings()).overlaySize)
  return { page, panel, send, saved }
}

// Compare rendered pixels with layout pixels, including zoom on ancestors.
export function renderedZoom(workspace: Locator) {
  return workspace.evaluate((el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth)
}

export async function drag(page: Page, name: string, dx: number, dy: number) {
  const handle = page.getByRole('button', { name, exact: true })
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 5 })
  await page.mouse.up()
}

export const seedConfig = {
  onboardingCompleted: true,
  startInTray: true,
  poeVersion: 2,
  overlayScale: 1,
  overlayScaleSet: true,
  overlayResizable: true,
}
