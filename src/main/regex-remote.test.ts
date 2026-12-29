import { describe, expect, it, vi } from 'vitest'
import {
  applyRegexPreset,
  bottomLeftSnapTarget,
  contentFracH,
  fitAnchorHeight,
  isAtSlotDefault,
  planPadSync,
  leftDockFracX,
  padSlotAnchor,
  padsToShow,
  resolvePadAnchor,
  toggleAction,
  anchorStoreKey,
  registerRegexRemotePads,
  setPadContentHeight,
  type RegexRemoteApplyDeps,
} from './regex-remote'
import type { OverlayAnchor, RegexPreset } from '@shared/types'
import { ALL_REGEX_REMOTE_KEYS } from '@shared/regex-remote-generators'
import { POE_SIDEBAR_RATIO } from '@shared/poe-geometry'

vi.mock('./windowing', () => ({ registerSecondaryOverlay: vi.fn(), getOverlayAnchor: vi.fn() }))
import { getOverlayAnchor, registerSecondaryOverlay } from './windowing'

function preset(over: Partial<RegexPreset>): RegexPreset {
  return {
    id: 'p1',
    generator: 'maps',
    tags: [],
    avoid: [],
    want: [],
    wantMode: 'any',
    qualifiers: {},
    nightmare: false,
    regex: 'abc',
    ...over,
  } as RegexPreset
}

function deps(over: Partial<RegexRemoteApplyDeps> = {}): {
  d: RegexRemoteApplyDeps
  focus: ReturnType<typeof vi.fn>
  paste: ReturnType<typeof vi.fn>
} {
  const focus = vi.fn()
  const paste = vi.fn()
  const d: RegexRemoteApplyDeps = {
    getPresets: () => [preset({ id: 'p1', regex: 'aaa' }), preset({ id: 'p2', regex: 'bbb' })],
    focusGame: focus,
    paste,
    defer: (fn) => fn(),
    ...over,
  }
  return { d, focus, paste }
}

describe('applyRegexPreset', () => {
  it('focuses the game then pastes the matching preset regex', () => {
    const { d, focus, paste } = deps()
    applyRegexPreset('p2', d)
    expect(focus).toHaveBeenCalledOnce()
    expect(paste).toHaveBeenCalledWith('bbb')
  })

  it('no-ops on an unknown preset id', () => {
    const { d, focus, paste } = deps()
    applyRegexPreset('nope', d)
    expect(focus).not.toHaveBeenCalled()
    expect(paste).not.toHaveBeenCalled()
  })

  it('no-ops when the matched preset has an empty regex', () => {
    const { d, focus, paste } = deps({
      getPresets: () => [preset({ id: 'p1', regex: '' })],
    })
    applyRegexPreset('p1', d)
    expect(focus).not.toHaveBeenCalled()
    expect(paste).not.toHaveBeenCalled()
  })
})

describe('leftDockFracX', () => {
  it('docks at the sidebar edge as a fraction of width (16:9)', () => {
    expect(leftDockFracX({ width: 1920, height: 1080 })).toBeCloseTo((1080 * POE_SIDEBAR_RATIO) / 1920)
  })
  it('is aspect-independent (computed from actual bounds)', () => {
    expect(leftDockFracX({ width: 2560, height: 1080 })).toBeCloseTo((1080 * POE_SIDEBAR_RATIO) / 2560)
  })
  it('falls back to a 16:9 estimate when bounds are missing or empty', () => {
    const expected = POE_SIDEBAR_RATIO / (16 / 9)
    expect(leftDockFracX(null)).toBeCloseTo(expected)
    expect(leftDockFracX(undefined)).toBeCloseTo(expected)
    expect(leftDockFracX({ width: 0, height: 0 })).toBeCloseTo(expected)
  })
})

describe('bottomLeftSnapTarget', () => {
  it('pins the bottom-left corner, growing upward when the window is taller', () => {
    const dock = { x: 100, y: 200, width: 160, height: 400 } // bottom = 600
    expect(bottomLeftSnapTarget(dock, { x: 0, y: 0, width: 180, height: 500 })).toEqual({
      x: 100,
      y: 100, // 200 + 400 - 500, so bottom stays 600
      width: 180,
      height: 500,
    })
  })
  it('keeps the left edge at the dock x regardless of the current position', () => {
    const dock = { x: 100, y: 200, width: 160, height: 400 }
    const t = bottomLeftSnapTarget(dock, { x: 999, y: 999, width: 160, height: 400 })
    expect(t.x).toBe(100)
    expect(t.y).toBe(200) // same size -> unchanged top
  })
})

describe('padSlotAnchor', () => {
  const tb = { width: 1920, height: 1080 }
  it('stash: last pad bottom-pinned at the XP bar, earlier pads stacked above it', () => {
    const heights = [0.1, 0.2]
    const bottom = padSlotAnchor('stash', tb, heights, 1)
    expect(bottom.fracX).toBeCloseTo(leftDockFracX(tb))
    expect(bottom.fracW).toBeCloseTo(0.09)
    expect(bottom.fracY).toBeCloseTo(0.75)
    expect(bottom.fracH).toBeCloseTo(0.2)
    const top = padSlotAnchor('stash', tb, heights, 0)
    expect(top.fracX).toBeCloseTo(leftDockFracX(tb))
    expect(top.fracY).toBeCloseTo(0.75 - 0.006 - 0.1)
    expect(top.fracH).toBeCloseTo(0.1)
  })
  it('vendor: first pad at the vendor dock, later pads hang below it', () => {
    const heights = [0.3, 0.1]
    expect(padSlotAnchor('vendor', tb, heights, 0).fracY).toBeCloseTo(0.4)
    const second = padSlotAnchor('vendor', tb, heights, 1)
    expect(second.fracX).toBeCloseTo(0.505)
    expect(second.fracY).toBeCloseTo(0.4 + 0.3 + 0.006)
  })
  it('stacked pads never overlap', () => {
    const heights = [0.15, 0.05, 0.2]
    for (const ctx of ['stash', 'vendor'] as const) {
      const a = heights.map((_, i) => padSlotAnchor(ctx, tb, heights, i))
      for (let i = 1; i < a.length; i++) expect(a[i].fracY).toBeGreaterThanOrEqual(a[i - 1].fracY + a[i - 1].fracH)
    }
  })
  describe('when one column is too tall', () => {
    const right = (a: { fracX: number; fracW: number }): number => a.fracX + a.fracW
    const overlaps = (a: OverlayAnchor, b: OverlayAnchor): boolean =>
      a.fracX < right(b) && b.fracX < right(a) && a.fracY < b.fracY + b.fracH && b.fracY < a.fracY + a.fracH
    const layout = (ctx: 'stash' | 'vendor', heights: number[], bounds = tb): OverlayAnchor[] =>
      heights.map((_, i) => padSlotAnchor(ctx, bounds, heights, i))

    it('vendor: uses the space above the dock before adding a column', () => {
      const [a, b] = layout('vendor', [0.35, 0.33])
      expect(a.fracX).toBeCloseTo(0.505)
      expect(b.fracX).toBeCloseTo(0.505)
      expect(a.fracY).toBeLessThan(0.4)
      expect(b.fracY + b.fracH).toBeCloseTo(0.95)
    })
    it('vendor: wraps to a top-aligned second column clear of the inventory', () => {
      const [a, b, c, d] = layout('vendor', [0.35, 0.33, 0.3, 0.2])
      expect(b.fracX).toBeCloseTo(a.fracX)
      expect(c.fracX).toBeGreaterThan(right(a))
      expect(d.fracX).toBeCloseTo(c.fracX)
      expect(c.fracY).toBeCloseTo(a.fracY)
      expect(right(c)).toBeLessThanOrEqual(1 - leftDockFracX(tb) + 1e-9)
    })
    it('stash: wraps to a second column on the right, both sitting on the XP bar', () => {
      const [a, b, c, d] = layout('stash', [0.35, 0.33, 0.3, 0.2])
      expect(a.fracX).toBeCloseTo(leftDockFracX(tb))
      expect(b.fracY + b.fracH).toBeCloseTo(0.95)
      expect(c.fracX).toBeGreaterThan(right(a))
      expect(d.fracY + d.fracH).toBeCloseTo(0.95)
    })
    it.each([
      ['16:9', { width: 1920, height: 1080 }],
      ['21:9', { width: 3440, height: 1440 }],
      ['4:3', { width: 1600, height: 1200 }],
    ])('keeps every pad on screen without overlap at %s', (_name, bounds) => {
      for (const ctx of ['stash', 'vendor'] as const) {
        for (const heights of [[0.35, 0.33, 0.3, 0.2], Array<number>(5).fill(0.4), Array<number>(6).fill(0.6)]) {
          const pads = layout(ctx, heights, bounds)
          pads.forEach((p, i) => {
            expect(p.fracX).toBeGreaterThanOrEqual(0)
            expect(right(p)).toBeLessThanOrEqual(1 + 1e-9)
            expect(p.fracY).toBeGreaterThanOrEqual(0)
            expect(p.fracY + p.fracH).toBeLessThanOrEqual(0.95 + 1e-9)
            for (const q of pads.slice(i + 1)) expect(overlaps(p, q)).toBe(false)
          })
        }
      }
    })
  })
})

describe('fitAnchorHeight', () => {
  it('keeps the bottom edge when the anchor sits in the lower half', () => {
    const a = fitAnchorHeight({ fracX: 0.3, fracY: 0.6, fracW: 0.07, fracH: 0.3 }, 0.1)
    expect(a.fracY).toBeCloseTo(0.8)
    expect(a.fracH).toBeCloseTo(0.1)
  })
  it('keeps the top edge when the anchor sits in the upper half', () => {
    const a = fitAnchorHeight({ fracX: 0.3, fracY: 0.1, fracW: 0.07, fracH: 0.2 }, 0.1)
    expect(a.fracY).toBeCloseTo(0.1)
    expect(a.fracH).toBeCloseTo(0.1)
  })
})

describe('resolvePadAnchor', () => {
  const def = { fracX: 0.1, fracY: 0.7, fracW: 0.07, fracH: 0.2 }
  it('refits a stored anchor to the content height', () => {
    const a = resolvePadAnchor({ fracX: 0.4, fracY: 0.5, fracW: 0.07, fracH: 0.5 }, def, 0.2)
    expect(a.fracX).toBeCloseTo(0.4)
    expect(a.fracH).toBeCloseTo(0.2)
  })
  it('uses the slot default when nothing is stored', () => {
    expect(resolvePadAnchor(undefined, def, 0.2)).toEqual(def)
  })
})

describe('padsToShow', () => {
  it('lists keys in game order that have presets', () => {
    expect(padsToShow([preset({ generator: 'beasts' }), preset({ generator: 'maps' })], 1)).toEqual(['maps', 'beasts'])
  })
  it('counts a legacy preset without generator as maps', () => {
    expect(padsToShow([preset({ generator: undefined })], 1)).toEqual(['maps'])
  })
  it('falls back to the first key when empty', () => {
    expect(padsToShow([], 1)).toEqual(['maps'])
    expect(padsToShow([], 2)).toEqual(['waystones'])
  })
  it('ignores keys the game does not have', () => {
    expect(padsToShow([preset({ generator: 'beasts' })], 2)).toEqual(['waystones'])
  })
})

describe('toggleAction', () => {
  it('shows missing pads when only some are visible', () => {
    expect(toggleAction(['maps'], ['maps', 'vendor'])).toBe('show-missing')
    expect(toggleAction([], ['maps'])).toBe('show-missing')
  })
  it('hides all when every wanted pad is visible', () => {
    expect(toggleAction(['maps', 'vendor'], ['maps', 'vendor'])).toBe('hide-all')
  })
})

describe('anchorStoreKey', () => {
  it('namespaces by game', () => {
    expect(anchorStoreKey(2, 'tablet')).toBe('poe2:tablet')
  })
})

describe('contentFracH', () => {
  it('divides content px by game height, capped', () => {
    expect(contentFracH(216, 1080)).toBeCloseTo(0.2)
    expect(contentFracH(5000, 1080)).toBeCloseTo(0.6)
  })
  it('falls back when game height is unknown', () => {
    expect(contentFracH(100, undefined)).toBeCloseTo(0.4)
    expect(contentFracH(100, 0)).toBeCloseTo(0.4)
  })
})

describe('registerRegexRemotePads', () => {
  const onRepositioned = vi.fn()
  const specs = new Map<
    string,
    {
      htmlEntry: string
      escGroup?: string
      pointerOnly?: boolean
      defaultAnchor: () => { fracH: number }
      onFirstShow?: () => void
    }
  >()
  const fakes = new Map<
    string,
    {
      getWindow: ReturnType<typeof vi.fn>
      reapplyAnchor: ReturnType<typeof vi.fn>
      isVisible: ReturnType<typeof vi.fn>
    }
  >()
  it('registers every generator pad with its entry and esc group', () => {
    vi.mocked(registerSecondaryOverlay).mockImplementation(((spec: {
      id: string
      htmlEntry: string
      escGroup?: string
      pointerOnly?: boolean
      defaultAnchor: () => { fracH: number }
    }) => {
      specs.set(spec.id, spec)
      const fake = { getWindow: vi.fn(() => null), reapplyAnchor: vi.fn(), isVisible: vi.fn(() => false) }
      fakes.set(spec.id, fake)
      return fake
    }) as never)
    registerRegexRemotePads({
      getTargetBounds: () => ({ width: 1920, height: 1080 }),
      getPanelState: () => ({ leftPanelOpen: true, rightPanelOpen: true }),
      getVersion: () => 1,
      getStoredAnchor: () => undefined,
      onAnchorChanged: () => {},
      onRepositioned,
    })
    for (const key of ALL_REGEX_REMOTE_KEYS) {
      const spec = specs.get(`regex-remote-${key}`)
      expect(spec?.htmlEntry).toBe(`regex-remote.html?generator=${key}`)
      expect(spec?.escGroup).toBe('regex-remote')
      // The pads have no text fields. Taking the keyboard would leave wlroots
      // games without focus, so presets could not be pasted.
      expect(spec?.pointerOnly).toBe(true)
    }
  })
  it('sizes from the live window game height (DIP) and reapplies', () => {
    fakes
      .get('regex-remote-maps')
      ?.getWindow.mockReturnValue({ isDestroyed: () => false, getBounds: () => ({ height: 300 }) })
    vi.mocked(getOverlayAnchor).mockReturnValue({ fracX: 0, fracY: 0, fracW: 0.07, fracH: 0.3 })
    setPadContentHeight('maps', 216)
    expect(specs.get('regex-remote-maps')?.defaultAnchor().fracH).toBeCloseTo(0.216)
    expect(fakes.get('regex-remote-maps')?.reapplyAnchor).toHaveBeenCalled()
  })
  it('refits every visible pad when one pad changes height', () => {
    fakes.get('regex-remote-vendor')?.isVisible.mockReturnValue(true)
    fakes.get('regex-remote-vendor')?.reapplyAnchor.mockClear()
    setPadContentHeight('maps', 250)
    expect(fakes.get('regex-remote-vendor')?.reapplyAnchor).toHaveBeenCalled()
    fakes.get('regex-remote-vendor')?.isVisible.mockReturnValue(false)
  })
  it('reports pads it re-placed, since a reflow can move a pad between columns', () => {
    fakes.get('regex-remote-vendor')?.isVisible.mockReturnValue(true)
    onRepositioned.mockClear()
    setPadContentHeight('maps', 260)
    expect(onRepositioned.mock.calls.map(([key]) => key).sort()).toEqual(['maps', 'vendor'])
    fakes.get('regex-remote-vendor')?.isVisible.mockReturnValue(false)
    onRepositioned.mockClear()
    specs.get('regex-remote-vendor')?.onFirstShow?.()
    expect(onRepositioned).toHaveBeenCalledWith('vendor')
  })
  it('falls back to 0.4 with no window or anchor', () => {
    vi.mocked(getOverlayAnchor).mockReturnValue(null)
    setPadContentHeight('vendor', 216)
    expect(specs.get('regex-remote-vendor')?.defaultAnchor().fracH).toBeCloseTo(0.4)
  })
})

describe('planPadSync', () => {
  it('shows only categories that newly gained a preset', () => {
    expect(planPadSync(['a'], ['a', 'b'], ['a'])).toEqual({ hide: [], reflow: ['a'], show: ['b'] })
  })
  it('does not re-show a wanted pad the user closed', () => {
    expect(planPadSync(['a', 'b'], ['a', 'b'], ['a'])).toEqual({ hide: [], reflow: [], show: [] })
  })
  it('hides a visible pad that lost its last preset and reflows shifted ones', () => {
    expect(planPadSync(['a', 'b', 'c'], ['b', 'c'], ['a', 'b', 'c'])).toEqual({
      hide: ['a'],
      reflow: ['b', 'c'],
      show: [],
    })
  })
  it('reflows every kept pad when the stack changes (stacked positions depend on neighbours)', () => {
    expect(planPadSync(['a', 'b'], ['a', 'b', 'c'], ['a', 'b']).reflow).toEqual(['a', 'b'])
  })
  it('does not reflow when the stack is unchanged', () => {
    expect(planPadSync(['a', 'b'], ['a', 'b'], ['a', 'b']).reflow).toEqual([])
  })
})

describe('isAtSlotDefault', () => {
  const def = { fracX: 0.2, fracY: 0.5, fracW: 0.07, fracH: 0.3 }
  it('matches within eps', () => {
    expect(isAtSlotDefault({ ...def, fracX: 0.204, fracY: 0.496 }, def)).toBe(true)
  })
  it('rejects beyond eps on either axis', () => {
    expect(isAtSlotDefault({ ...def, fracX: 0.21 }, def)).toBe(false)
    expect(isAtSlotDefault({ ...def, fracY: 0.52 }, def)).toBe(false)
  })
})
