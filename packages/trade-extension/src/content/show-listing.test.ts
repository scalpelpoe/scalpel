// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRegroupSimilars } from '../enhancers/regroup-similars'
import { showListing } from './show-listing'
import { listing, makeCtx, poe1Sel, row } from './test-helpers'

const sel = { resultRow: '.resultset > .row', rowIdAttr: poe1Sel.rowIdAttr }

function results(ids: string[]) {
  const set = document.createElement('div')
  set.className = 'resultset'
  const rows = ids.map((id) => set.appendChild(row(id)))
  document.body.appendChild(set)
  const shown: string[] = []
  for (const r of rows) {
    r.scrollIntoView = vi.fn(() => {
      shown.push(r.style.display)
    })
    r.animate = vi.fn()
  }
  return { rows, shown }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('showListing', () => {
  it('scrolls to the row with the id and marks it', () => {
    const { rows } = results(['a', 'b'])
    showListing(document, sel, 'b')
    expect(rows[1].scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    expect(rows[1].animate).toHaveBeenCalled()
    expect(rows[0].scrollIntoView).not.toHaveBeenCalled()
  })

  it('does nothing when the page no longer has the listing', () => {
    const { rows } = results(['a'])
    showListing(document, sel, 'gone')
    expect(rows[0].scrollIntoView).not.toHaveBeenCalled()
  })

  it('opens the group that hides the row before it scrolls', () => {
    const { rows, shown } = results(['a', 'b'])
    const e = createRegroupSimilars()
    const ctx = makeCtx({ selectors: { ...poe1Sel, ...sel } })()
    const same = { ...listing('a'), seller: { account: 'x', character: null } }
    for (const r of rows) e.apply(r, same, ctx)
    expect(rows[1].style.display).toBe('none')
    showListing(document, sel, 'b')
    expect(shown).toEqual([''])
  })
})
