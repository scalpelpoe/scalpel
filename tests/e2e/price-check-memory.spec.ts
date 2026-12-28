import { expect, test, type Page } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'
import { openPriceOverlay, priceCheck } from './helpers/price-item'

// Exact-item filter memory: re-checking an item the user adjusted reopens where
// they left it; a different item opens on its own defaults; Reset goes back.

async function closeOverlay(scalpel: Awaited<ReturnType<typeof launchScalpelE2E>>, page: Page): Promise<void> {
  await scalpel.app.evaluate(({ BrowserWindow }) => {
    const overlay = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
    overlay?.webContents.send('overlay-hide')
  })
  // The renderer finishes the close animation asynchronously. Opening the next
  // item before that transition ends lets its completion hide the new item.
  await expect(page.getByTestId('overlay-panel')).toBeHidden()
}

const row = (page: Page, text: string) => page.locator('div.group, div').filter({ hasText: text }).last()

test('re-checking an adjusted item restores its filters; Reset goes back to defaults', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { onboardingCompleted: true, startInTray: true, tradeNeverAutoSearch: true },
  })
  try {
    const page = await openPriceOverlay(scalpel)

    // Item A: edit Life min 90 -> 95, untick Fire Resistance.
    await priceCheck(scalpel, 100)
    await expect(page.getByText('+# to maximum Life')).toBeVisible()
    await page.getByText('90', { exact: true }).click()
    await page.locator('input[type="number"]').fill('95')
    await page.locator('input[type="number"]').press('Enter')
    await page.getByText('+#% to Fire Resistance').click()
    await expect(page.getByText('95', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toBeVisible()
    await closeOverlay(scalpel, page)
    await expect(page.getByText('+# to maximum Life')).toHaveCount(0)

    // Item B (different roll): opens on its own defaults, no Reset chip.
    await priceCheck(scalpel, 120)
    await expect(page.getByText('108', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toHaveCount(0)
    await closeOverlay(scalpel, page)

    // Item A again: restored.
    await priceCheck(scalpel, 100)
    await expect(page.getByText('95', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toBeVisible()
    const fireChecked = await row(page, '+#% to Fire Resistance').locator('text=✓').count()
    expect(fireChecked).toBe(0)

    // Reset: defaults back, chip gone, and the memory is forgotten.
    await page.getByText('Reset', { exact: true }).click()
    await expect(page.getByText('90', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toHaveCount(0)
    await closeOverlay(scalpel, page)
    await priceCheck(scalpel, 100)
    await expect(page.getByText('90', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toHaveCount(0)
  } finally {
    await scalpel.cleanup()
  }
})
