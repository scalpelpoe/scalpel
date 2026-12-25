import { expect, it } from 'vitest'
import { nextZoom } from './usePanelZoom'

it('steps from custom scales and resets independently of the available space', () => {
  const frame = { width: 720, height: 600 }
  expect(nextZoom(1.15, 1, frame)).toBe(1.25)
  expect(nextZoom(1.15, -1, frame)).toBe(1.1)
  expect(nextZoom(1.15, 0, frame)).toBeNull()
  expect(nextZoom(0.5, -1, frame)).toBe(0.5)
  expect(nextZoom(2.5, 1, frame)).toBe(3)
  expect(nextZoom(3, 1, frame)).toBe(3)
})

it('stops zoom-in before a small panel loses its controls and allows zooming back out', () => {
  const frame = { width: 440, height: 300 }
  expect(nextZoom(1.75, 1, frame)).toBe(2)
  expect(nextZoom(2, 1, frame)).toBe(2)
  expect(nextZoom(3, 1, frame)).toBe(3)
  expect(nextZoom(3, -1, frame)).toBe(2.5)
  expect(nextZoom(2, 0, frame)).toBeNull()
})
