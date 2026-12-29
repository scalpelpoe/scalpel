// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fixtureRows, listing, location1, makeCtx } from '../content/test-helpers'
import { normalizeListing, type RawListing } from '../listings/normalize'
import type { Listing } from '../listings/types'
import { bundledSelectors } from '../site/selectors'
import { maxSockets } from './max-sockets'

const ctx = makeCtx({ location: { ...location1, game: 'poe2' }, selectors: bundledSelectors.games.poe2 })
const withSkills = (...skillSockets: number[]): Listing => ({
  ...listing('x'),
  item: { ...listing('x').item, skillSockets },
})
/** Sockets drawn on each "Grants Skill" line of the row. */
const drawn = (row: Element) =>
  [...row.querySelectorAll('.item-popup__property--skill')].map(
    (line) =>
      line.querySelector('[data-st-skill-sockets]')?.shadowRoot?.querySelectorAll('.st-gem-sockets i').length ?? 0,
  )

afterEach(() => {
  document.body.innerHTML = ''
})

describe('skill sockets', () => {
  it('shows them on the captured listings, inside the skill line', () => {
    const { result } = JSON.parse(readFileSync(join(__dirname, '../../test/fixtures/poe2/fetch-response.json'), 'utf8'))
    const listings = (result as RawListing[]).map(normalizeListing)
    const { rows } = fixtureRows('poe2', listings.length)
    listings.forEach((l, i) => maxSockets.apply(rows[i], l, ctx()))
    expect(rows.map(drawn)).toEqual([[], [3], [3], [3]])
  })

  it('leaves a skill without sockets alone, next to one that has them', () => {
    const row = fixtureRows('poe2', 2).rows[1]
    const line = row.querySelector('.item-popup__property--skill') as Element
    line.after(line.cloneNode(true))
    maxSockets.apply(row, withSkills(0, 4), ctx())
    expect(drawn(row)).toEqual([0, 4])
  })

  it('shows nothing when the page has a different number of skill lines', () => {
    const row = fixtureRows('poe2', 2).rows[1]
    maxSockets.apply(row, withSkills(3, 4), ctx())
    expect(drawn(row)).toEqual([0])
  })

  it('is idempotent, and cleanup puts the line back', () => {
    const row = fixtureRows('poe2', 2).rows[1]
    const line = row.querySelector('.item-popup__property--skill') as Element
    const before = line.outerHTML
    maxSockets.apply(row, withSkills(5), ctx())
    maxSockets.apply(row, withSkills(5), ctx())
    expect(row.querySelectorAll('[data-st-skill-sockets]')).toHaveLength(1)
    expect(drawn(row)).toEqual([5])
    maxSockets.cleanup?.(row)
    expect(line.outerHTML).toBe(before)
  })
})
