import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchScalpelE2E, type ScalpelE2EApp } from './helpers/electron'

// Use the real renderer and preload with synthetic game geometry. E2E runs
// without the native tracker, so no game or user settings are needed.
async function openOverlay({ app }: ScalpelE2EApp) {
  const opening = app.waitForEvent('window')
  await app.evaluate(
    async ({ BrowserWindow }, dir) => {
      const win = new BrowserWindow({
        width: 1280,
        height: 720,
        frame: false,
        webPreferences: { preload: `${dir}/preload/index.js`, sandbox: false, contextIsolation: true },
      })
      await win.loadFile(`${dir}/renderer/index.html`)
    },
    join(process.cwd(), 'out'),
  )
  const page = await opening
  const panel = page.getByTestId('overlay-panel')
  await expect(panel).toBeAttached()
  const win = await app.browserWindow(page)
  const send = async (channel: string, ...args: unknown[]) =>
    win.evaluate((w, event) => w.webContents.send(event.channel, ...event.args), { channel, args })
  await send('game-bounds', { gameWidth: 1280, gameHeight: 720, sidebarWidth: 444 })
  await send('poe-version', 2)
  await send('open-view', 'regex')
  await expect(panel.getByRole('button', { name: 'Overlay width' })).toBeVisible()
  const saved = () => page.evaluate(async () => (await window.api.getSettings()).overlaySize)
  return { page, panel, send, saved }
}

async function drag(page: Page, name: string, dx: number, dy: number) {
  const handle = page.getByRole('button', { name, exact: true })
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 5 })
  await page.mouse.up()
}

const seedConfig = { onboardingCompleted: true, startInTray: true, poeVersion: 2, overlayScale: 1 }

test('edge and corner drags reflow at stable text size and preserve the dock anchor', async () => {
  const scalpel = await launchScalpelE2E({ seedConfig })
  try {
    const { page, panel, send, saved } = await openOverlay(scalpel)
    const avoid = panel.getByRole('button', { name: 'Avoid', exact: true })
    await expect(avoid).toHaveCSS('font-size', '13px')
    const start = (await panel.boundingBox())!
    await drag(page, 'Resize overlay', -100, -150)
    await expect.poll(saved).toEqual({ width: start.width + 100, height: start.height - 150 })
    const right = (await panel.boundingBox())!
    expect(right.x + right.width).toBeCloseTo(start.x + start.width)
    await send('cursor-side', 'left')
    await expect.poll(async () => (await panel.boundingBox())?.x).toBe(443)
    await drag(page, 'Overlay width', 80, 0)
    await expect.poll(saved).toEqual({ width: start.width + 180, height: start.height - 150 })
    expect((await panel.boundingBox())!.x).toBe(443)
    await expect(avoid).toHaveCSS('font-size', '13px')
    await panel.getByRole('button', { name: 'Overlay height' }).press('ArrowUp')
    await expect.poll(saved).toEqual({ width: start.width + 180, height: start.height - 160 })
    await panel.getByRole('button', { name: 'Resize overlay' }).dblclick()
    await expect.poll(saved).toEqual({})
    await expect(panel).toHaveCSS('width', `${start.width}px`)
  } finally {
    await scalpel.cleanup()
  }
})

test('zoomed drags preview without writing, cancel cleanly and restore a temporarily constrained size', async () => {
  const overlaySize = { width: 520, height: 420 }
  const scalpel = await launchScalpelE2E({ seedConfig: { ...seedConfig, overlaySize, overlayScale: 1.25 } })
  try {
    const { page, panel, send, saved } = await openOverlay(scalpel)
    const width = panel.getByRole('button', { name: 'Overlay width' })
    await expect(panel).toHaveCSS('width', '650px')
    const box = (await width.boundingBox())!
    await page.mouse.move(box.x + 2, box.y + 40)
    await page.mouse.down()
    await page.mouse.move(box.x - 98, box.y + 40)
    await expect(panel).toHaveCSS('width', '750px')
    expect(await saved()).toEqual(overlaySize)
    await width.dispatchEvent('pointercancel')
    await page.mouse.up()
    await expect(panel).toHaveCSS('width', '650px')
    await drag(page, 'Overlay width', -100, 0)
    await expect.poll(saved).toEqual({ width: 600, height: 420 })
    await send('game-bounds', { gameWidth: 900, gameHeight: 540, sidebarWidth: 333 })
    await expect.poll(async () => (await panel.boundingBox())!.width).toBeLessThan(750)
    await send('game-bounds', { gameWidth: 1280, gameHeight: 720, sidebarWidth: 444 })
    await expect(panel).toHaveCSS('width', '750px')
    await width.press('Enter')
    await expect.poll(saved).toEqual({})
  } finally {
    await scalpel.cleanup()
  }
})

test('200% text keeps the waystone list and custom font control usable in a short saved panel', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { ...seedConfig, fontScale: 2, overlaySize: { width: 440, height: 350 } },
  })
  try {
    const { panel, send, saved } = await openOverlay(scalpel)
    await expect(panel).toHaveCSS('width', '440px')
    await expect(panel).toHaveCSS('height', '350px')
    await expect(panel.getByLabel('Saved regex name')).toBeVisible()
    await panel.getByRole('button', { name: 'Avoid', exact: true }).click()
    const row = panel.locator('.sticky-group-header + div').first()
    await expect(row.locator('span').first()).toHaveCSS('font-size', '28px')
    await row.click()
    await expect(panel.getByRole('button', { name: 'Copy', exact: true })).toBeEnabled()
    const workspace = panel.locator('.regex-workspace')
    expect(await workspace.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await send('open-view', 'setup', 'view')
    const fonts = panel.getByRole('group', { name: /Font scale/ })
    await fonts.getByRole('button', { name: 'Custom' }).click()
    await fonts.getByRole('button', { name: /Font scale.*200%/ }).press('Enter')
    const input = fonts.getByRole('spinbutton')
    await expect(input).toBeFocused()
    await input.fill('125')
    await input.press('Enter')
    await expect(fonts.getByRole('button', { name: 'Custom' })).toHaveCSS('font-size', '16.25px')
    await panel.getByRole('button', { name: 'Automatic' }).click()
    await expect.poll(saved).toEqual({})
  } finally {
    await scalpel.cleanup()
  }
})
