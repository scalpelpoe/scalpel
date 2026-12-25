import { expect, test, type Locator } from '@playwright/test'

// The test profile uses the standard dark theme. Resolve color-mix and stacked
// translucent fills in Chromium, including dimming on unchecked filter rows.
// This checks primary labels on solid fills, not game pixels behind native windows.
export async function checkLabelContrast(workspace: Locator, name: string) {
  const minimum = await workspace.locator('[data-reading-row] > span:first-of-type').evaluateAll((labels) => {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    function luminance(offset: number, pixels: Uint8ClampedArray) {
      return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const v = pixels[offset + i] / 255
        return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      }, 0)
    }
    return Math.min(
      ...labels.map((label) => {
        // Pixel 0 is just the background. Pixel 1 includes the text color.
        ctx.clearRect(0, 0, 2, 1)
        ctx.globalCompositeOperation = 'source-over'
        ctx.fillStyle = getComputedStyle(label).color
        ctx.fillRect(1, 0, 1, 1)
        for (let el: Element | null = label; el; el = el.parentElement) {
          const style = getComputedStyle(el)
          ctx.globalCompositeOperation = 'destination-over'
          ctx.fillStyle = style.backgroundColor
          ctx.fillRect(0, 0, 2, 1)
          if (style.opacity !== '1') {
            ctx.globalCompositeOperation = 'destination-in'
            ctx.fillStyle = 'rgba(0,0,0,' + style.opacity + ')'
            ctx.fillRect(0, 0, 2, 1)
          }
        }
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, 2, 1)
        const pixels = ctx.getImageData(0, 0, 2, 1).data
        const a = luminance(0, pixels),
          b = luminance(4, pixels)
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      }),
    )
  })
  expect(Number.isFinite(minimum)).toBe(true)
  await test
    .info()
    .attach(name, { body: `${name} · minimum label contrast ${minimum.toFixed(2)} to 1`, contentType: 'text/plain' })
  expect.soft(minimum, name + ' modifier contrast').toBeGreaterThanOrEqual(4.5)
}
