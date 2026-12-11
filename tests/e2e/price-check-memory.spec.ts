import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'

// Exact-item filter memory: re-checking an item the user adjusted reopens where
// they left it; a different item opens on its own defaults; Reset goes back.

function rareBow(life: number) {
  return {
    itemClass: 'Bows',
    rarity: 'Rare',
    name: `Doom Thirst ${life}`,
    baseType: 'Spine Bow',
    mapTier: 0,
    itemLevel: 84,
    quality: 0,
    sockets: '',
    linkedSockets: 0,
    armour: 0,
    evasion: 0,
    energyShield: 0,
    ward: 0,
    block: 0,
    reqStr: 0,
    reqDex: 0,
    reqInt: 0,
    corrupted: false,
    identified: true,
    mirrored: false,
    synthesised: false,
    fractured: false,
    transfigured: false,
    blighted: false,
    scourged: false,
    zanaMemory: false,
    implicitCount: 0,
    gemLevel: 0,
    stackSize: 1,
    influence: [],
    explicits: [`+${life} to maximum Life`, '+40% to Fire Resistance'],
    implicits: [],
    enchants: [],
    imbues: [],
  }
}

function filtersFor(life: number) {
  return [
    {
      id: 'explicit.stat_3299347043',
      text: '+# to maximum Life',
      value: life,
      min: Math.floor(life * 0.9),
      max: null,
      enabled: true,
      type: 'explicit',
    },
    {
      id: 'explicit.stat_3372524247',
      text: '+#% to Fire Resistance',
      value: 40,
      min: 36,
      max: null,
      enabled: true,
      type: 'explicit',
    },
  ]
}

async function priceCheck(scalpel: Awaited<ReturnType<typeof launchScalpelE2E>>, life: number): Promise<void> {
  await scalpel.app.evaluate(
    ({ BrowserWindow }, payload) => {
      const overlay = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
      if (!overlay) throw new Error('no overlay window')
      overlay.webContents.send('price-check-open')
      overlay.webContents.send('price-check', payload)
    },
    {
      item: rareBow(life),
      statFilters: filtersFor(life),
      league: 'Standard',
      chaosPerDivine: 200,
      sessionId: life,
      learnedDecisions: {},
    },
  )
}

async function closeOverlay(scalpel: Awaited<ReturnType<typeof launchScalpelE2E>>): Promise<void> {
  await scalpel.app.evaluate(({ BrowserWindow }) => {
    const overlay = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
    overlay?.webContents.send('overlay-hide')
  })
}

const row = (page: Page, text: string) => page.locator('div.group, div').filter({ hasText: text }).last()

test('re-checking an adjusted item restores its filters; Reset goes back to defaults', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: { onboardingCompleted: true, startInTray: true, tradeNeverAutoSearch: true },
  })
  try {
    // The e2e app boots without the overlay; open the overlay renderer ourselves.
    const out = join(process.cwd(), 'out')
    await scalpel.app.evaluate(({ BrowserWindow }, dir) => {
      const win = new BrowserWindow({
        width: 520,
        height: 900,
        show: true,
        webPreferences: { preload: `${dir}/preload/index.js`, sandbox: false, contextIsolation: true },
      })
      void win.loadFile(`${dir}/renderer/index.html`)
    }, out)
    await expect.poll(() => scalpel.app.windows().some((p) => p.url().endsWith('index.html'))).toBe(true)
    const page = scalpel.app.windows().find((p) => p.url().endsWith('index.html'))!
    await page.waitForLoadState('domcontentloaded')
    await expect.poll(() => page.evaluate(() => typeof window.api?.getSettings)).toBe('function')

    // Item A: edit Life min 90 -> 95, untick Fire Resistance.
    await priceCheck(scalpel, 100)
    await expect(page.getByText('+# to maximum Life')).toBeVisible()
    await page.getByText('90', { exact: true }).click()
    await page.locator('input[type="number"]').fill('95')
    await page.locator('input[type="number"]').press('Enter')
    await page.getByText('+#% to Fire Resistance').click()
    await expect(page.getByText('95', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toBeVisible()
    await closeOverlay(scalpel)
    await expect(page.getByText('+# to maximum Life')).toHaveCount(0)

    // Item B (different roll): opens on its own defaults, no Reset chip.
    await priceCheck(scalpel, 120)
    await expect(page.getByText('108', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toHaveCount(0)
    await closeOverlay(scalpel)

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
    await closeOverlay(scalpel)
    await priceCheck(scalpel, 100)
    await expect(page.getByText('90', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset', { exact: true })).toHaveCount(0)
  } finally {
    await scalpel.cleanup()
  }
})
