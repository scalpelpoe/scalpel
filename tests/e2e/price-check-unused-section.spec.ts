import { expect, test } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'
import { openPriceOverlay, priceCheck, statFilters } from './helpers/price-item'

// Titles with active filters slide into the bar, so they paint above it. One with none has no
// place there and has to scroll away behind it.
test('the title of a section with nothing ticked goes behind the category bar', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: {
      onboardingCompleted: true,
      startInTray: true,
      tradeNeverAutoSearch: true,
      tradeShowSearchLabels: true,
    },
  })
  try {
    const page = await openPriceOverlay(scalpel)
    const [life, ...rest] = statFilters
    const more = Array.from({ length: 30 }, (_, i) => ({ ...life, id: `explicit.more_${i}`, text: `Mod ${i}` }))
    await priceCheck(scalpel, 100, [
      { ...life, id: 'pseudo.life', type: 'pseudo' },
      { ...life, id: 'rune.life', type: 'rune', enabled: false },
      ...rest,
      ...more,
    ])
    const title = page.locator('[data-dock="rune"] [data-dock-label]')
    await expect(title).toBeVisible()

    const covered = await title.evaluate(async (label) => {
      const list = label.closest<HTMLElement>('[data-dock-list]')!
      const zoom = list.getBoundingClientRect().width / list.offsetWidth
      const top = () => (label.getBoundingClientRect().top - list.getBoundingClientRect().top) / zoom
      list.scrollTop += top() - 8
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const box = label.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return { top: Math.round(top()), behind: hit != null && !label.contains(hit) }
    })
    expect(covered).toEqual({ top: 8, behind: true })
  } finally {
    await scalpel.cleanup()
  }
})
