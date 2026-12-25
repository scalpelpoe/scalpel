import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchScalpelE2E, type ScalpelE2EApp } from './helpers/electron'

// Use the real renderer and preload with synthetic game geometry. E2E runs
// without the native tracker, so no game or user settings are needed.
async function openOverlay({ app }: ScalpelE2EApp, resizable = true, game = { width: 1280, height: 720 }) {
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
  // The tools mount hidden before the game attaches, as on a normal launch.
  await send('poe-version', 2)
  await expect(page.getByRole('button', { name: 'Waystones', includeHidden: true })).toBeAttached()
  await send('game-bounds', {
    gameWidth: game.width,
    gameHeight: game.height,
    sidebarWidth: Math.round(game.height * 0.6166),
  })
  await send('open-view', 'regex')
  await expect(panel.getByRole('button', { name: 'Overlay width' })).toHaveCount(resizable ? 1 : 0)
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

const seedConfig = {
  onboardingCompleted: true,
  startInTray: true,
  poeVersion: 2,
  overlayScale: 1,
  overlayResizable: true,
}

test('edge and corner drags reflow at stable text size and preserve the dock anchor', async () => {
  const scalpel = await launchScalpelE2E({ seedConfig })
  try {
    const { page, panel, send, saved } = await openOverlay(scalpel)
    const avoid = panel.getByRole('button', { name: 'Avoid', exact: true })
    await expect(avoid).toHaveCSS('font-size', '11px')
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
    await expect(avoid).toHaveCSS('font-size', '11px')
    await panel.getByRole('button', { name: 'Overlay height' }).press('ArrowUp')
    await expect.poll(saved).toEqual({ width: start.width + 180, height: start.height - 160 })
    const limit = start.height - 160
    await expect(panel).toHaveCSS('height', `${limit}px`)
    await panel.getByRole('button', { name: 'Custom', exact: true }).click()
    await expect.poll(async () => (await panel.boundingBox())!.height).toBeLessThan(limit)
    // Widening a short view with a slightly unsteady hand keeps the height limit.
    await drag(page, 'Resize overlay', 20, -3)
    await expect.poll(saved).toEqual({ width: start.width + 200, height: limit })
    await panel.getByRole('button', { name: 'Waystones', exact: true }).click()
    await expect(panel).toHaveCSS('height', `${limit}px`)
    await panel.getByRole('button', { name: 'Resize overlay' }).dblclick()
    await expect.poll(saved).toEqual({})
    await expect(panel).toHaveCSS('width', `${start.width}px`)
    // The list scrolls on its own, and a view with little content stays short.
    await avoid.click()
    const workspace = panel.locator('.regex-workspace')
    expect(await workspace.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
    await panel.getByRole('button', { name: 'Custom', exact: true }).click()
    await expect.poll(async () => (await panel.boundingBox())!.height).toBeLessThan(start.height - 100)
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
    const save = panel.getByRole('button', { name: 'Save & Bind' })
    await expect(save).toHaveAttribute('aria-pressed', 'false')
    await save.click()
    await expect(panel.getByLabel('Saved regex name')).toBeVisible()
    await save.click()
    await panel.getByRole('button', { name: 'Avoid', exact: true }).click()
    const name = /increased Monster Damage/
    const checkbox = panel.getByRole('checkbox', { name })
    await expect(panel.getByText(name).first()).toHaveCSS('font-size', '28px')
    await panel.getByRole('button', { name: /^Prefixes/ }).focus()
    const keyboard = panel.page().keyboard
    await keyboard.press('Tab')
    await expect(checkbox).toBeFocused()
    await keyboard.press('Space')
    await expect(checkbox).toBeChecked()
    await keyboard.press('Tab')
    await keyboard.press('Enter')
    const roll = panel.getByRole('spinbutton', { name })
    await expect(roll).toBeFocused()
    await roll.fill('17')
    await roll.press('Enter')
    await expect(panel.getByRole('button', { name: /increased Monster Damage.*17/ })).toBeFocused()
    await keyboard.press('Tab')
    await expect(panel.getByRole('button', { name: /Dangerous risk .*increased Monster Damage/ })).toBeFocused()
    await expect(panel.getByRole('button', { name: 'Copy', exact: true })).toBeEnabled()
    const workspace = panel.locator('.regex-workspace')
    expect(await workspace.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await send('open-view', 'setup', 'view')
    const fonts = panel.getByRole('group', { name: /Font Scaling/ })
    await fonts.getByRole('button', { name: 'Custom' }).click()
    await fonts.getByRole('button', { name: /Font Scaling.*200%/ }).press('Enter')
    const input = fonts.getByRole('spinbutton')
    await expect(input).toBeFocused()
    await input.fill('125')
    await input.press('Enter')
    await expect(fonts.getByRole('button', { name: 'Custom' })).toHaveCSS('font-size', '15px')
    await panel.getByRole('button', { name: 'Reset', exact: true }).click()
    await expect.poll(saved).toEqual({})
  } finally {
    await scalpel.cleanup()
  }
})

test('View has independent size scrubbers inside the resize box that fit at 200% text', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { ...seedConfig, fontScale: 2, overlaySize: { width: 440, height: 350 } },
  })
  try {
    const { page, panel, send, saved } = await openOverlay(scalpel)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await send('open-view', 'setup', 'view')
    const toggle = panel.getByRole('switch', { name: 'Drag edges to resize' })
    await expect(toggle).toBeChecked()
    await expect(toggle.getByRole('button', { name: 'Reset', exact: true })).toBeVisible()
    const label = toggle.locator('.value')
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(panel.getByRole('button', { name: 'View', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.getByTitle('Settings', { exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(panel.getByTitle('Settings', { exact: true })).toHaveCSS('transition-duration', '0.001s')
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    // Docked left, the field moves with the panel edge. The scrub must keep tracking.
    await send('cursor-side', 'left')
    await expect.poll(async () => (await panel.boundingBox())?.x).toBe(443)
    await button('Width 440').scrollIntoViewIfNeeded()
    await drag(page, 'Width 440', 40, 0)
    await expect.poll(async () => (await saved())?.width).toBeGreaterThan(440)
    const { width } = (await saved())!
    await expect(panel).toHaveCSS('width', `${width}px`)
    await page.screenshot({ path: test.info().outputPath('sizes.png') })
    await button('Max height 350').click()
    const maxHeight = panel.getByRole('spinbutton', { name: 'Max height', exact: true })
    await maxHeight.fill('340')
    await maxHeight.press('Enter')
    await expect.poll(saved).toEqual({ width, height: 340 })
    await expect(panel).toHaveCSS('height', '340px')
    await button(`Width ${width}`).click()
    const input = panel.getByRole('spinbutton', { name: 'Width', exact: true })
    await input.fill('503')
    await input.press('Enter')
    await expect.poll(saved).toEqual({ width: 503, height: 340 })
    await expect(toggle).toBeChecked()
    await button('Reset').click()
    await expect.poll(saved).toEqual({})
    await expect(toggle).toBeChecked()
  } finally {
    await scalpel.cleanup()
  }
})

test('Save & Bind starts open on a tall game that attaches after the tools mount', async () => {
  const scalpel = await launchScalpelE2E({ seedConfig })
  try {
    const { panel } = await openOverlay(scalpel, true, { width: 2560, height: 1440 })
    await expect(panel.getByRole('button', { name: 'Save & Bind' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await scalpel.cleanup()
  }
})

test('resizing is off by default, and turning it off keeps the saved size', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { ...seedConfig, overlayResizable: undefined, overlaySize: { width: 600 } },
  })
  try {
    const { page, panel, send, saved } = await openOverlay(scalpel, false)
    const grip = panel.getByRole('button', { name: 'Overlay width' })
    await expect(panel).toHaveCSS('width', '600px')
    await expect(grip).toHaveCount(0)
    await send('open-view', 'setup', 'view')
    const toggle = panel.getByRole('switch', { name: 'Drag edges to resize' })
    await toggle.click()
    await expect(grip).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('box.png') })
    // Quick toggling reads as a double-click, which must not select the labels.
    await toggle.locator('.value + div > div').last().dblclick()
    expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe('')
    await toggle.click()
    await expect(grip).toHaveCount(0)
    await expect(panel).toHaveCSS('width', '600px')
    const reset = panel.getByRole('button', { name: 'Reset', exact: true })
    await page.screenshot({ path: test.info().outputPath('reset.png') })
    await reset.press('Enter')
    await expect.poll(saved).toEqual({})
    await expect(panel).toHaveCSS('width', '540px')
    await expect(reset).toHaveCount(0)
    // Using Reset must not also flip the toggle around it.
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
  } finally {
    await scalpel.cleanup()
  }
})

test('dragging the panel keeps the related items on screen and the panel at full width', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { ...seedConfig, poeVersion: 1, tradeNeverAutoSearch: true, overlaySize: { height: 550 } },
  })
  try {
    const { page, panel, send } = await openOverlay(scalpel)
    await send('poe-version', 1)
    await send('price-check-open')
    await send('price-check', {
      item: {
        ...{ itemClass: 'Map Fragments', rarity: 'Normal', name: 'Mortal Hope', baseType: 'Mortal Hope' },
        ...{ itemLevel: 84, quality: 0, sockets: '', linkedSockets: 0, stackSize: 1, identified: true },
        ...{ influence: [], explicits: [], implicits: [], enchants: [], imbues: [] },
      },
      statFilters: [],
      league: 'Standard',
      chaosPerDivine: 200,
      sessionId: 1,
      learnedDecisions: {},
    })
    const related = page.getByText('Mortal Hope', { exact: true }).first()
    await expect(related).toBeVisible()
    // This short price check should leave the game visible below the content.
    await expect.poll(async () => (await panel.boundingBox())!.height).toBeLessThan(550)
    // Right dock: 130px of related items plus a 6px gap stay to the left.
    for (let i = 0; i < 2; i++) {
      const box = (await panel.boundingBox())!
      await page.mouse.move(box.x + 200, box.y + 20)
      await page.mouse.down()
      await page.mouse.move(box.x - 1500, box.y + 80, { steps: 8 })
      await page.mouse.up()
      await expect.poll(async () => (await panel.boundingBox())!.x).toBeCloseTo(136)
      expect((await panel.boundingBox())!.width).toBeCloseTo(540)
      expect((await related.boundingBox())!.x).toBeGreaterThanOrEqual(0)
    }
    await page.screenshot({ path: test.info().outputPath('dragged.png') })
  } finally {
    await scalpel.cleanup()
  }
})
