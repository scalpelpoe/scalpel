import { expect, test } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'
import { openOverlay, seedConfig } from './helpers/overlay'
import { rareBow } from './helpers/price-item'

const blockWith = (conditions: number) => ({
  id: 'block-0',
  visibility: 'Show',
  conditions: Array.from({ length: conditions }, (_, i) => ({
    type: 'ItemLevel',
    operator: '>=',
    values: [String(i + 1)],
  })),
  actions: [],
  continue: false,
  lineStart: 0,
  lineEnd: conditions + 1,
})

test('the filter tab scrolls when the block is taller than the panel', async () => {
  const scalpel = await launchScalpelE2E({ seedConfig })
  try {
    const { page, panel, send } = await openOverlay(scalpel)
    const show = async (life: number, conditions: number) => {
      const block = blockWith(conditions)
      const match = { block, blockIndex: 0, isFirstMatch: true, evaluatedConditions: [], hasUnknowns: false }
      await send('overlay-data', { item: rareBow(life), matches: [match] }, 'item')
      await expect(panel.getByText(`Doom Thirst ${life}`).first()).toBeVisible()
    }
    const scroller = panel.getByTestId('filter-scroll')

    // A short block fits, and the panel shrinks to it.
    await show(50, 1)
    expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    const short = (await panel.boundingBox())!

    await show(100, 40)

    const box = (await panel.boundingBox())!
    expect(box.height).toBeGreaterThan(short.height)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 5000)
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    // The panel clips its content, so the end is only reachable if the scroller stays inside it.
    const inner = (await scroller.boundingBox())!
    expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height)
  } finally {
    await scalpel.cleanup()
  }
})
