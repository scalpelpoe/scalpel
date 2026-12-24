import { describe, expect, it, vi } from 'vitest'
import { reloadExtension } from './reload'

describe('reloadExtension', () => {
  it('reloads at most three times per frame', () => {
    const location = { hash: '', reload: vi.fn() }
    const history = {
      replaceState: (_data: unknown, _title: string, url: string) => {
        location.hash = url
      },
    }
    const target = { location, history } as unknown as Window
    for (let i = 0; i < 5; i++) reloadExtension(target)
    expect(location.reload).toHaveBeenCalledTimes(3)
  })
})
