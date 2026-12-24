// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AssetStore } from '../tree/assets'
import type { GLView } from '../tree/gl'
import type { TreeModel } from '../tree/model'
import { TreeCanvas } from './TreeCanvas'

const gl = vi.hoisted(() => ({ lose: () => {}, draws: [] as GLView[], destroyed: 0 }))
vi.mock('../tree/gl', () => ({
  cssColor: () => [0, 0, 0, 1],
  TreeGL: {
    create: (_canvas: unknown, _sheet: unknown, onLost: () => void) => {
      gl.lose = onLost
      return {
        draw: (v: GLView) => {
          gl.draws.push(v)
          return false
        },
        setModel: () => {},
        set: () => {},
        destroy: () => {
          gl.destroyed++
        },
      }
    },
  },
}))

const model = {
  nodes: new Map([[7, { id: 7, x: 0, y: 0, r: 50, hidden: false }]]),
  edges: [],
  hub: null,
  ascendancy: null,
} as unknown as TreeModel
const art = new AssetStore({ assets: {}, disabled: {}, lods: {} }, async () => new Blob())

beforeEach(() => {
  gl.draws = []
  gl.destroyed = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly fn: () => void) {}
      observe = () => this.fn()
      disconnect = () => {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    queueMicrotask(fn)
    return 1
  })
  HTMLCanvasElement.prototype.setPointerCapture = () => {}
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 400))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup() {
  const onActive = vi.fn()
  const onLost = vi.fn()
  const view = render(
    <TreeCanvas
      model={model}
      art={art}
      layers={{}}
      bounds={[-1000, -1000, 1000, 1000]}
      view="tree"
      active={null}
      onActive={onActive}
      card={null}
      onLost={onLost}
      onUnsupported={() => {}}
    />,
  )
  const canvas = screen.getByRole('img', { name: 'Passive tree' })
  const touch = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', pointerId: number, clientX: number) =>
    fireEvent[type](canvas, { pointerId, pointerType: 'touch', clientX, clientY: 200, button: 0 })
  return { view, onActive, onLost, touch, scale: () => gl.draws.at(-1)?.scale ?? 0 }
}

it('opens a node on a tap', () => {
  const { touch, onActive } = setup()
  touch('pointerDown', 1, 200)
  touch('pointerUp', 1, 200)
  expect(onActive).toHaveBeenLastCalledWith(7)
})

it('closes the card and zooms on a pinch, and keeps the zoom when a third finger lifts', async () => {
  const { touch, onActive, scale } = setup()
  await act(async () => {})
  const before = scale()
  touch('pointerDown', 1, 150)
  touch('pointerDown', 2, 250)
  expect(onActive).toHaveBeenLastCalledWith(null)
  await act(async () => void touch('pointerMove', 2, 350))
  expect(scale()).toBeCloseTo(before * 2)

  touch('pointerDown', 3, 390)
  touch('pointerUp', 1, 150)
  await act(async () => void touch('pointerMove', 3, 390))
  expect(scale()).toBeCloseTo(before * 2)
})

it('asks for a new canvas when the WebGL context is lost, unless it closed first', () => {
  vi.useFakeTimers()
  const { view, onLost } = setup()
  gl.lose()
  vi.advanceTimersByTime(500)
  expect(onLost).toHaveBeenCalledTimes(1)
  gl.lose()
  view.unmount()
  vi.advanceTimersByTime(500)
  expect(onLost).toHaveBeenCalledTimes(1)
  expect(gl.destroyed).toBe(1)
})
