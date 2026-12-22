// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adoptCss, createShadowHost, getSheetCss, sharedSheet, supportsAdoptedSheets } from './shadow'

const styleTexts = (root: ShadowRoot) => [...root.querySelectorAll('style')].map((s) => s.textContent)

describe('createShadowHost', () => {
  it('creates a host with an open shadow root and the row sheet by default', () => {
    const { host, root } = createShadowHost(document, 'st-test')
    expect(host.id).toBe('st-test')
    expect(host.shadowRoot).toBe(root)
    if (supportsAdoptedSheets(root)) expect(root.adoptedStyleSheets).toEqual([sharedSheet(getSheetCss('row'))])
    else expect(styleTexts(root)).toEqual([getSheetCss('row')])
  })

  it('row roots carry only row rules: no Tailwind, no rail', () => {
    // vitest stubs ?inline CSS to ''; read the sources.
    const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
    const row = src('./row.css')
    expect(row).toContain('.st-chip')
    expect(row).not.toMatch(/@tailwind|\.st-rail/)
    expect(src('./shell.css')).toContain('.st-rail')
    expect(src('./shell.css')).not.toMatch(/@tailwind/)
    expect(src('../sidebar/sidebar.css')).toMatch(/renderer\/src\/styles\.css/)
  })

  it('shares one sheet per kind across hosts', () => {
    const a = createShadowHost(document)
    const b = createShadowHost(document)
    if (supportsAdoptedSheets(a.root)) expect(a.root.adoptedStyleSheets[0]).toBe(b.root.adoptedStyleSheets[0])
    else expect(styleTexts(b.root)).toEqual(styleTexts(a.root))
  })
})

describe('adoptCss', () => {
  it('adds a sheet once, ahead of the others when asked', () => {
    const { root } = createShadowHost(document, undefined, 'shell')
    adoptCss(root, '.x{}', { first: true })
    adoptCss(root, '.x{}', { first: true })
    if (supportsAdoptedSheets(root)) {
      expect(root.adoptedStyleSheets).toEqual([sharedSheet('.x{}'), sharedSheet(getSheetCss('shell'))])
    } else {
      expect(styleTexts(root)).toEqual(['.x{}', getSheetCss('shell')])
    }
  })
})

describe('adoptCss when the engine refuses adopted sheets (Firefox content scripts, I3)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('falls back to a <style> when assigning adoptedStyleSheets throws', () => {
    vi.stubGlobal(
      'CSSStyleSheet',
      class {
        replaceSync() {}
      },
    )
    const host = document.createElement('div')
    const root = host.attachShadow({ mode: 'open' })
    Object.defineProperty(root, 'adoptedStyleSheets', {
      configurable: true,
      get: () => [],
      set: () => {
        throw new DOMException("Sheets can't be shared across documents", 'NotAllowedError')
      },
    })
    expect(supportsAdoptedSheets(root)).toBe(true)
    expect(() => adoptCss(root, '.firefox{}')).not.toThrow()
    expect(styleTexts(root)).toEqual(['.firefox{}'])
    adoptCss(root, '.firefox{}')
    expect(styleTexts(root)).toEqual(['.firefox{}'])
  })
})
