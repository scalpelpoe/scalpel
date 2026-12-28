import { expect, test } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'
import { filtersFor, openPriceOverlay, priceCheck } from './helpers/price-item'

// Chromium steps a focused number input on wheel, but scrolls the list instead
// unless something on the way listens non-passively. Ctrl+wheel zoom does, so
// leave the resizable overlay off, as it is by default.
test('the wheel changes the number being edited and scrolls the list everywhere else', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { onboardingCompleted: true, startInTray: true, tradeNeverAutoSearch: true },
  })
  try {
    const page = await openPriceOverlay(scalpel)
    // Enough rows that the list can scroll.
    const [life, resistance] = filtersFor(100)
    const more = Array.from({ length: 40 }, (_, i) => ({ ...resistance, id: `explicit.stat_${i}`, text: `Mod ${i}` }))
    await priceCheck(scalpel, 100, [life, ...more])
    const list = page.locator('[data-dock-list]')
    const scrolled = () => list.evaluate((el) => el.scrollTop)

    await page.getByText('90', { exact: true }).click()
    const input = page.locator('input[type="number"]')
    await expect(input).toBeFocused()
    await input.hover()
    await page.mouse.wheel(0, 120)
    await expect(input).toHaveValue('89')
    await page.mouse.wheel(0, 120)
    await expect(input).toHaveValue('88')
    expect(await scrolled()).toBe(0)
    await page.mouse.wheel(0, -120)
    await expect(input).toHaveValue('89')

    await input.press('Enter')
    await expect(page.getByText('89', { exact: true })).toBeVisible()
    await page.mouse.wheel(0, 120)
    await expect.poll(scrolled).toBeGreaterThan(0)
    // Scrolled down, the wheel up has somewhere to go too, and must still step the field.
    await page.getByText('36', { exact: true }).nth(8).click()
    await input.hover()
    const before = await scrolled()
    expect(before).toBeGreaterThan(0)
    await page.mouse.wheel(0, -120)
    await expect(input).toHaveValue('37')
    expect(await scrolled()).toBe(before)
  } finally {
    await scalpel.cleanup()
  }
})
