import { expect, test, type Locator } from '@playwright/test'
import { launchScalpelE2E } from '../e2e/helpers/electron'
import { drag, openOverlay, seedConfig } from '../e2e/helpers/overlay'
import { capture } from './capture'
import { statFilters, rareBow } from '../e2e/helpers/price-item'

async function center(row: Locator) {
  await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await expect(row).toBeInViewport()
  await row.evaluate(() => document.fonts.ready.then(() => undefined))
  const box = (await row.boundingBox())!
  return { x: box.x + box.width / 3, y: box.y + box.height / 2 }
}

// Hit testing catches clipping by nested scrollers, sticky headers and other rows.
// The old test checked the frame and scrollTop, both of which can look correct
// after the active scroll container has changed.
async function expectReadingPosition(row: Locator, point: { x: number; y: number }) {
  await expect
    .poll(() => row.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), point), {
      message: 'The same modifier should still be under the reading point',
      timeout: 1500,
    })
    .toBe(true)
}

for (const [name, width, height, cap] of [
  ['720p', 1280, 720, 681],
  ['1080p', 1920, 1080, 1041],
  ['1080p with a saved height', 1920, 1080, 680],
] as const) {
  test(`Wheel zoom preserves the modifier under the pointer at ${name}`, async () => {
    const scalpel = await launchScalpelE2E({ seedConfig: { ...seedConfig, overlaySize: { height: cap } } })
    try {
      const { page, panel } = await openOverlay(scalpel, true, width, height)
      await panel.getByRole('button', { name: 'Avoid', exact: true }).click()
      const row = panel.locator('.sticky-group-header ~ div').nth(15)
      const point = await center(row)
      const wheel = await page.context().newCDPSession(page)
      await capture(panel, 'Before zoom')
      for (const [deltaY, expected] of [
        [-120, 1.1],
        [120, 1],
      ]) {
        await wheel.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY, modifiers: 2 })
        await expect.poll(() => page.evaluate(async () => (await window.api.getSettings()).overlayZoom)).toBe(expected)
        if (deltaY < 0) await capture(panel, 'After zoom')
        await expectReadingPosition(row, point)
      }
    } finally {
      await scalpel.cleanup()
    }
  })
}

test('A bottom edge drag preserves the reading row across compact mode', async ({}, info) => {
  const scalpel = await launchScalpelE2E({ seedConfig })
  try {
    const { panel, page } = await openOverlay(scalpel)
    await panel.getByRole('button', { name: 'Avoid', exact: true }).click()
    const row = panel.locator('.sticky-group-header ~ div').nth(15)
    const point = await center(row)
    await capture(panel, 'Before drag')
    const perf = await page.context().newCDPSession(page)
    await perf.send('Performance.enable')
    const layouts = async () => {
      const { metrics } = await perf.send('Performance.getMetrics')
      return Object.fromEntries(metrics.map((m) => [m.name, m.value]))
    }
    const from = await layouts()
    await drag(page, 'Overlay height', 0, -66)
    await expect(panel).toHaveCSS('height', '615px')
    const to = await layouts()
    await info.attach('Layout cost', {
      body: `Five drag steps · ${to.LayoutCount - from.LayoutCount} layouts · ${((to.LayoutDuration - from.LayoutDuration) * 1000).toFixed(1)} ms in layout`,
      contentType: 'text/plain',
    })
    await capture(panel, 'After drag')
    await expectReadingPosition(row, point)
    await drag(page, 'Overlay height', 0, 66)
    await expect(panel).toHaveCSS('height', '681px')
    await expectReadingPosition(row, point)
  } finally {
    await scalpel.cleanup()
  }
})

test('Keyboard zoom keeps a focused price filter visible when the header starts scrolling', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { ...seedConfig, tradeNeverAutoSearch: true, overlaySize: { height: 480 } },
  })
  try {
    const { panel, page, send } = await openOverlay(scalpel)
    await send('poe-version', 1)
    await send('price-check-open')
    await send('price-check', {
      item: rareBow(100),
      statFilters,
      league: 'Standard',
      chaosPerDivine: 200,
      sessionId: 101,
      learnedDecisions: {},
    })
    for (const index of [0, 5]) {
      const row = panel.locator('.price-workspace [data-reading-row]').nth(index)
      const checkbox = row.getByRole('checkbox')
      await checkbox.focus()
      const point = await center(row)
      for (const [key, value] of [
        ['Control+=', 1.1],
        ['Control+=', 1.25],
        ['Control+0', 1],
      ] as const) {
        await page.keyboard.press(key)
        await expect.poll(() => page.evaluate(async () => (await window.api.getSettings()).overlayZoom)).toBe(value)
        await expect(checkbox).toBeFocused()
        await expect(checkbox).toBeInViewport()
        await expectReadingPosition(row, point)
      }
    }
  } finally {
    await scalpel.cleanup()
  }
})
