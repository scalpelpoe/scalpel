import { expect, test, type Locator } from '@playwright/test'
import en from '../../messages/en.json'
import tr from '../../messages/tr.json'
import de from '../../messages/de.json'
import es from '../../messages/es.json'
import { launchScalpelE2E } from '../e2e/helpers/electron'
import { openOverlay, seedConfig } from '../e2e/helpers/overlay'
import { statFilters, rareBow } from '../e2e/helpers/price-item'
import { capture, inspect } from './capture'
import { checkLabelContrast } from './contrast'

const languages = { en, tr, de, es }
const cases = [
  { width: 1280, height: 720, locale: 'en', scale: 1, font: 1, zoom: 1 },
  { width: 1920, height: 1080, locale: 'tr', scale: 1, font: 1.25, zoom: 1.25 },
  { width: 2560, height: 1440, locale: 'de', scale: 1.5, font: 1, zoom: 1.5 },
  { width: 3840, height: 2160, locale: 'es', scale: 2, font: 1, zoom: 2 },
  { width: 1280, height: 720, locale: 'en', scale: 1, font: 2, zoom: 1, size: { width: 440, height: 350 } },
  { width: 1280, height: 720, locale: 'en', scale: 1, font: 1.25, zoom: 2, size: { width: 440, height: 350 } },
] as const

async function checkRows(workspace: Locator, row: Locator, size: number) {
  const label = row.locator(':scope > span').first()
  await expect.soft(label).toHaveCSS('font-size', size + 'px')
  const metrics = await workspace.evaluate((el) => {
    const rows = Array.from(el.querySelectorAll<HTMLElement>('[data-reading-row]'))
    const widths = rows.map((r) => {
      const text = r.querySelector<HTMLElement>(':scope > span')!
      return text.clientWidth / parseFloat(getComputedStyle(text).fontSize)
    })
    const overflow = [el, ...rows].filter((r) => r.scrollWidth > r.clientWidth + 1).length
    const overlaps = rows.filter((r) => {
      const boxes = Array.from(r.children, (c) => c.getBoundingClientRect()).filter((b) => b.width && b.height)
      return boxes.some((a, i) =>
        boxes
          .slice(i + 1)
          .some(
            (b) =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
          ),
      )
    }).length
    return { minEm: Math.min(...widths), overflow, overlaps }
  })
  expect.soft(metrics.overflow, 'Rows wider than their container').toBe(0)
  expect.soft(metrics.overlaps, 'Overlapping modifier controls').toBe(0)
  // Even at combined 200% zoom and enlarged type, leave space for words.
  expect.soft(metrics.minEm, 'Narrowest modifier label in em').toBeGreaterThanOrEqual(6)
  // A long modifier can exceed the whole viewport. Keep at least two lines
  // visible together, or the entire label if it's shorter.
  const readable = await label.evaluate(
    (el) =>
      new Promise<boolean>((resolve) => {
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect()
          const rect = entry.boundingClientRect
          const line = (parseFloat(getComputedStyle(el).lineHeight) * rect.height) / (el as HTMLElement).offsetHeight
          resolve(entry.intersectionRect.height + 1 >= Math.min(rect.height, 2 * line))
        })
        observer.observe(el)
      }),
  )
  expect.soft(readable, 'Clipped modifier label').toBe(true)
  await label.click({ trial: true, timeout: 2500 })
}

for (const scenario of cases) {
  const { width, height, locale, scale, font, zoom } = scenario
  const size = 'size' in scenario ? scenario.size : undefined
  const labels = { ...en, ...languages[locale] }
  test(`${width}×${height} · ${locale} · ${size ? '440×350' : 'automatic'} · text ${font * 100}% · zoom ${zoom * 100}%`, async () => {
    const scalpel = await launchScalpelE2E({
      seedConfig: {
        ...seedConfig,
        locale,
        overlayScale: scale,
        fontScale: font,
        overlayZoom: zoom,
        overlaySize: size,
        tradeNeverAutoSearch: true,
      },
    })
    try {
      const { panel, page, send } = await openOverlay(scalpel, true, 1280, 720, labels)
      // Use real renderer CSS pixels even when the host display is smaller.
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
      await send('game-bounds', { gameWidth: width, gameHeight: height, sidebarWidth: Math.round(width * 0.347) })
      await panel.getByRole('button', { name: labels.regex_subtab_avoid, exact: true }).click()
      const workspace = panel.locator('.regex-workspace')
      const first = workspace.locator('[data-reading-row]').first()
      await first.locator(':scope > span').first().click()
      await first.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await capture(panel, 'Waystones')
      await checkRows(workspace, first, 14 * font)
      await checkLabelContrast(workspace, 'Waystones')
      await inspect(scalpel.userDataDir, 'Waystones')
      await send('poe-version', 1)
      await send('price-check-open')
      await send('price-check', {
        item: rareBow(100),
        statFilters,
        league: 'Standard',
        chaosPerDivine: 200,
        sessionId: 100,
        learnedDecisions: {},
      })
      const price = panel.locator('.price-workspace')
      const rows = price.locator('[data-reading-row]')
      await expect(rows).toHaveCount(statFilters.length)
      const last = rows.last()
      const checkbox = last.getByRole('checkbox')
      await checkbox.focus()
      await expect(checkbox).toBeFocused()
      await checkbox.press('Space')
      await expect(checkbox).toHaveAttribute('aria-checked', 'false')
      await expect(checkbox).toBeFocused()
      await last.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await capture(panel, 'Price check')
      await checkRows(price, last, 13 * font)
      await checkLabelContrast(price, 'Price check')
      await inspect(scalpel.userDataDir, 'Price check')
      const grip = panel.getByRole('button', { name: labels.overlay_width, exact: true })
      const start = (await panel.boundingBox())!
      await grip.press('ArrowLeft')
      await expect.poll(async () => (await panel.boundingBox())!.width).toBeGreaterThan(start.width)
      await expect(grip).toBeFocused()
      await expect(last.locator(':scope > span').first()).toHaveCSS('font-size', 13 * font + 'px')
    } finally {
      await scalpel.cleanup()
    }
  })
}
