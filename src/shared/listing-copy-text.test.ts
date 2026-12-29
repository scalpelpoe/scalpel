import { describe, expect, it } from 'vitest'
import response from '../../packages/trade-extension/test/fixtures/poe2/fetch-response.json'
import { type CopyTextItem, listingCopyText } from './listing-copy-text'

const items = response.result.map((r) => r.item as unknown as CopyTextItem)

describe('listingCopyText on a real trade2 fetch response', () => {
  it('has items to check', () => {
    expect(items.length).toBeGreaterThan(0)
  })

  it.each(items.map((i) => [i.typeLine, i] as const))('rebuilds %s', (typeLine, item) => {
    const text = listingCopyText(item)
    expect(text).toMatch(/^Item Class: /)
    expect(text).toContain(typeLine)
    expect(text).not.toMatch(/\[[^\]]*\|[^\]]*\]/)
  })
})
