import { expect, test } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'
import { openOverlay, seedConfig } from './helpers/overlay'
import { rareBow, statFilters } from './helpers/price-item'

const listings = Array.from({ length: 40 }, (_, i) => ({
  id: `listing-${i}`,
  price: { amount: 50 + i, currency: 'divine' },
  account: `Seller${i}`,
  online: true,
  instantBuyout: true,
}))

// The list's edge and the bar pinned to it can round to different pixels, depending on
// where the item header ends. Layout can't show that, so look at what gets painted.
test('no listing shows between the item header and the category bar', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { ...seedConfig, overlayResizable: false, tradeShowSearchLabels: true },
    // The overlay only showed the gap on scaled displays.
    switches: ['--force-device-scale-factor=1.5'],
  })
  try {
    await scalpel.app.evaluate(({ ipcMain }, listings) => {
      ipcMain.removeHandler('trade-search')
      ipcMain.handle('trade-search', () => ({ total: listings.length, listings, queryId: 'test', remainingIds: [] }))
    }, listings)
    const { page, send } = await openOverlay(scalpel, false, 1920, 1080)
    await send('price-check-open')
    await send('price-check', {
      item: rareBow(100),
      statFilters,
      league: 'Standard',
      chaosPerDivine: 200,
      sessionId: 1,
      learnedDecisions: {},
    })
    const results = page.locator('[data-dock-results]')
    await expect(results).toBeVisible()
    await page.addStyleTag({
      content: `[data-dock-results] > :not(.price-pinned), [data-dock-results] > :not(.price-pinned) * {
        background: #f0f !important; color: #f0f !important; }`,
    })

    const list = page.locator('[data-dock-list]')
    const leaks: number[] = []
    for (let step = 0; step < 16; step++) {
      const { x, y } = await list.evaluate(async (el, extra) => {
        ;(el.previousElementSibling as HTMLElement).style.marginBottom = `${extra}px`
        // Past the filters, so listings are under the pinned rows.
        el.scrollTop = el.querySelector<HTMLElement>('[data-dock-results]')!.offsetTop + 300
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        return el.getBoundingClientRect()
      }, step / 16)
      expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(300)
      const shot = await page.screenshot({ clip: { x: Math.ceil(x) + 30, y: Math.floor(y) - 2, width: 20, height: 8 } })
      const pink = await page.evaluate(async (png) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        const { data } = context.getImageData(0, 0, image.width, image.height)
        return data.some((red, i) => i % 4 === 0 && red - data[i + 1] > 40 && data[i + 2] - data[i + 1] > 40)
      }, shot.toString('base64'))
      if (pink) leaks.push(step)
    }
    expect(leaks).toEqual([])
  } finally {
    await scalpel.cleanup()
  }
})
