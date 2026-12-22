import { describe, expect, it } from 'vitest'
import { restorableView } from './view'

describe('restorableView', () => {
  it('brings back the view that was open before the update', () => {
    expect(restorableView('regex')).toBe('regex')
    expect(restorableView('plugin:x')).toBe('plugin:x')
  })

  it.each([undefined, '', 'idle', 'livehits'])('brings nothing back for %j', (saved) => {
    expect(restorableView(saved)).toBeNull()
  })
})
